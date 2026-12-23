import { randomUUID, randomBytes } from "node:crypto";
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getAppCheck } from "firebase-admin/app-check";
import { FieldPath, FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { onRequest } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";

if (!getApps().length) initializeApp();

const REGION = process.env.FUNCTIONS_REGION || "us-central1";
const ALLOWED_ORIGINS = [
  "https://huynhattran.github.io",
  "http://localhost:5000",
  "http://127.0.0.1:5000"
];
const INTERNAL_EMAIL_DOMAIN = "@accounts.eduquiz.local";

setGlobalOptions({ region: REGION, maxInstances: 10 });

const auth = getAuth();
const db = getFirestore();

function send(res, status, body) {
  res.set("Cache-Control", "no-store");
  return res.status(status).json(body);
}

function cors(req, res) {
  const origin = req.get("origin");
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Vary", "Origin");
  }
  res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Firebase-AppCheck");
  res.set("Access-Control-Max-Age", "3600");
  if (req.method === "OPTIONS") {
    res.status(204).send("");
    return true;
  }
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    send(res, 403, { error: "Origin not allowed" });
    return true;
  }
  return false;
}

function parseJson(req, res) {
  if (!req.is("application/json")) {
    send(res, 415, { error: "Content-Type must be application/json" });
    return null;
  }
  const input = req.body;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    send(res, 400, { error: "Invalid JSON body" });
    return null;
  }
  return input;
}

export function normalizeRateLimitEndpoint(value) {
  return String(value || "api").replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 80) || "api";
}

export function getEndpointRateLimit(endpoint) {
  const limits = {
    createmanageduser: 8,
    startstudentquiz: 8,
    submitstudentquiz: 8,
    changeownpassword: 5
  };
  return limits[normalizeRateLimitEndpoint(endpoint)] || 90;
}

export function isAppCheckEnforced(value = process.env.ENFORCE_APP_CHECK) {
  return value === "true";
}

async function enforceRequestProtection(req, uid, endpointName) {
  if (isAppCheckEnforced()) {
    const appCheckToken = req.get("X-Firebase-AppCheck") || "";
    if (!appCheckToken) throw new Error("APP_CHECK_REQUIRED");
    await getAppCheck().verifyToken(appCheckToken);
  }

  // Prefer the explicit exported function name so emulator and deployed buckets match.
  const endpoint = normalizeRateLimitEndpoint(endpointName || process.env.K_SERVICE || req.get("host") || req.path || "api");
  const windowKey = Math.floor(Date.now() / 60000);
  const maximum = getEndpointRateLimit(endpoint);
  const bucketId = encodeURIComponent(uid) + "__" + endpoint;
  const bucketRef = db.collection("_rate_limits").doc(bucketId);
  await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(bucketRef);
    const count = snapshot.exists && snapshot.data()?.windowKey === windowKey ? Number(snapshot.data()?.count || 0) : 0;
    if (count >= maximum) throw new Error("RATE_LIMITED");
    tx.set(bucketRef, {
      uid,
      endpoint,
      windowKey,
      count: count + 1,
      expiresAt: Timestamp.fromMillis((windowKey + 2) * 60000)
    });
  });
}

async function requireActor(req, allowedRoles, endpointName) {
  const header = req.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return { error: "Missing bearer token", status: 401 };

  try {
    const decoded = await auth.verifyIdToken(match[1], true);
    const snapshot = await db.collection("users").doc(decoded.uid).get();
    const profile = snapshot.exists ? snapshot.data() : null;
    if (!profile || profile.status !== "active") {
      return { error: "Account is not active", status: 403 };
    }
    if (!allowedRoles.includes(profile.role)) {
      return { error: "Insufficient role", status: 403 };
    }
    await enforceRequestProtection(req, decoded.uid, endpointName);
    return { uid: decoded.uid, profile, authTime: decoded.auth_time };
  } catch (error) {
    if (error.message === "RATE_LIMITED") return { error: "Too many requests. Please try again shortly.", status: 429 };
    if (error.message === "APP_CHECK_REQUIRED") return { error: "App Check verification is required", status: 403 };
    if (error.code && String(error.code).startsWith("app-check/")) return { error: "App Check verification failed", status: 403 };
    if (typeof error.code === "number" || (error.code && String(error.code).startsWith("firestore/"))) {
      console.error("Request protection failed", error);
      return { error: "Could not authorize request", status: 503 };
    }
    return { error: "Invalid or expired token", status: 401 };
  }
}

function normalizeUsername(value) {
  return String(value ?? "").trim().toLowerCase();
}

function usernameToEmailAlias(value) {
  const normalized = normalizeUsername(value);
  const alias = normalized.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .replace(/[^a-z0-9._-]+/g, ".")
    .replace(/\.{2,}/g, ".")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, 50);
  let hash = 2166136261;
  for (const byte of Buffer.from(normalized, "utf8")) {
    hash ^= byte;
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return alias || `user-${hash.toString(36)}`;
}

function isValidUsername(value) {
  return value.length > 0 && value.length <= 80
    && !value.includes("/")
    && !/[\u0000-\u001F\u007F]/.test(value);
}

export function validateManagedUser(input) {
  const username = normalizeUsername(input.username);
  const name = String(input.name ?? input.fullName ?? username).trim();
  const role = String(input.role ?? "");
  const classId = input.classId ? String(input.classId).trim() : null;
  const suppliedPassword = String(input.password ?? "");
  const password = role === "student" && !suppliedPassword
    ? randomBytes(18).toString("base64url")
    : suppliedPassword;

  if (!isValidUsername(username)) return { error: "Invalid username" };
  if (!name || name.length > 80) return { error: "Invalid name" };
  if (password.length < 8 || password.length > 128) return { error: "Password must be 8–128 characters" };
  if (!["teacher", "student"].includes(role)) return { error: "Invalid role" };
  if (role === "student" && !classId) return { error: "Student must have a classId" };
  if (role === "teacher" && classId) return { error: "Teacher account cannot be assigned to a student class" };

  return { username, name, password, role, classId, generatedPassword: role === "student" && !suppliedPassword };
}

export const usernameToEmail = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;
  const username = normalizeUsername(input.username);
  if (!isValidUsername(username)) return send(res, 400, { error: "Invalid username" });

  // This is a deterministic mapping only; it does not reveal whether an account exists.
  const alias = usernameToEmailAlias(username);
  return send(res, 200, { email: alias + INTERNAL_EMAIL_DOMAIN });
});

export const createManagedUser = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;

  const actor = await requireActor(req, ["admin", "teacher"], "createManagedUser");
  if (actor.error) return send(res, actor.status, { error: actor.error });

  const validated = validateManagedUser(input);
  if (validated.error) return send(res, 400, { error: validated.error });

  const { username, name, password, role, classId, generatedPassword } = validated;
  if (actor.profile.role === "admin" && role !== "teacher") {
    return send(res, 403, { error: "Admins may create teacher accounts only" });
  }
  if (actor.profile.role === "teacher" && role !== "student") {
    return send(res, 403, { error: "Teachers may create student accounts only" });
  }

  let teacherUid = null;
  if (role === "student") {
    const classSnapshot = await db.collection("categories").doc(classId).get();
    const classData = classSnapshot.exists ? classSnapshot.data() : null;
    if (!classData || classData.ownerUid !== actor.uid) {
      return send(res, 403, { error: "Class does not belong to this teacher" });
    }
    teacherUid = actor.uid;
  }

  const usernameRef = db.collection("usernames").doc(username);
  const requestId = randomUUID();
  let reserved = false;
  let uid = null;

  try {
    await db.runTransaction(async (tx) => {
      const existingProfilesQuery = db.collection("users")
        .where("username", "==", username)
        .limit(1);
      const [existing, existingProfiles] = await Promise.all([
        tx.get(usernameRef),
        tx.get(existingProfilesQuery)
      ]);
      if (existing.exists || !existingProfiles.empty) throw new Error("USERNAME_TAKEN");
      tx.create(usernameRef, {
        status: "creating",
        requestId,
        createdAt: FieldValue.serverTimestamp()
      });
    });
    reserved = true;

    const user = await auth.createUser({
      email: usernameToEmailAlias(username) + INTERNAL_EMAIL_DOMAIN,
      password,
      displayName: name,
      disabled: false
    });
    uid = user.uid;
    await auth.setCustomUserClaims(uid, { role });

    const profile = {
      uid,
      username,
      name,
      fullName: name,
      role,
      status: "active",
      classId,
      teacherUid,
      createdBy: actor.uid,
      authProvider: "password",
      mustChangePassword: true,
      createdAt: FieldValue.serverTimestamp()
    };

    await db.runTransaction(async (tx) => {
      const reservation = await tx.get(usernameRef);
      if (!reservation.exists || reservation.data()?.requestId !== requestId) {
        throw new Error("RESERVATION_LOST");
      }
      if (classId) {
        const currentClass = await tx.get(db.collection("categories").doc(classId));
        if (!currentClass.exists || currentClass.data()?.ownerUid !== actor.uid) {
          throw new Error("CLASS_NOT_OWNED");
        }
        tx.update(currentClass.ref, { studentProvisioningVersion: FieldValue.increment(1) });
      }
      tx.create(db.collection("users").doc(uid), profile);
      tx.update(usernameRef, {
        uid,
        status: "active",
        createdAt: FieldValue.serverTimestamp()
      });
    });

    return send(res, 201, {
      ok: true,
      user: { uid, username, name, role, classId, teacherUid, mustChangePassword: true, ...(generatedPassword ? { temporaryPassword: password } : {}) }
    });
  } catch (error) {
    if (uid) {
      try { await auth.deleteUser(uid); } catch (cleanupError) {
        console.error("Failed to clean up partially-created Auth user", cleanupError);
      }
    }
    if (reserved) {
      try {
        await db.runTransaction(async (tx) => {
          const reservation = await tx.get(usernameRef);
          if (reservation.exists && reservation.data()?.requestId === requestId) {
            tx.delete(usernameRef);
          }
        });
      } catch (cleanupError) {
        console.error("Failed to release username reservation", cleanupError);
      }
    }
    if (error.message === "USERNAME_TAKEN" || error.code === "auth/email-already-exists") {
      return send(res, 409, { error: "Username already exists" });
    }
    if (error.message === "CLASS_NOT_OWNED") return send(res, 409, { error: "Class ownership changed; account was not created" });
    console.error("createManagedUser failed", error);
    return send(res, 500, { error: "Could not create account" });
  }
});


const CLASS_ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/;

export function validateClassInput(input) {
  const name = String(input.name ?? "").trim();
  const id = input.id == null ? null : String(input.id).trim();
  const icon = input.icon == null ? "fa-folder" : String(input.icon).trim();
  if (!name || name.length > 80) return { error: "Class name must be 1–80 characters" };
  if (id !== null && !CLASS_ID_PATTERN.test(id)) return { error: "Invalid class id" };
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(icon)) return { error: "Invalid class icon" };
  return { name, id, icon };
}

async function handleTeacherClasses(req, res) {
  if (cors(req, res)) return;
  const actor = await requireActor(req, ["teacher"], "teacherClasses");
  if (actor.error) return send(res, actor.status, { error: actor.error });

  if (req.method === "GET") {
    const snapshot = await db.collection("categories")
      .where("ownerUid", "==", actor.uid).get();
    return send(res, 200, {
      ok: true,
      classes: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
    });
  }

  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;
  const action = String(input.action ?? "");
  if (action === "delete") {
    const deleteId = String(input.id ?? "").trim();
    if (!CLASS_ID_PATTERN.test(deleteId)) return send(res, 400, { error: "Invalid class id" });
    input.id = deleteId;
  }
  const validated = action === "delete" ? { id: String(input.id) } : validateClassInput(input);
  if (validated.error) return send(res, 400, { error: validated.error });

  if (action === "create") {
    const id = validated.id || db.collection("categories").doc().id;
    const ref = db.collection("categories").doc(id);
    try {
      await db.runTransaction(async (tx) => {
        const existing = await tx.get(ref);
        if (existing.exists) throw new Error("CLASS_EXISTS");
        tx.create(ref, {
          id,
          name: validated.name,
          icon: validated.icon,
          ownerUid: actor.uid,
          createdBy: actor.uid,
          studentProvisioningVersion: 0,
          quizProvisioningVersion: 0,
          createdAt: FieldValue.serverTimestamp()
        });
      });
      return send(res, 201, { ok: true, class: { id, name: validated.name, icon: validated.icon, ownerUid: actor.uid, createdBy: actor.uid } });
    } catch (error) {
      if (error.message === "CLASS_EXISTS") return send(res, 409, { error: "Class id already exists" });
      console.error("teacherClasses create failed", error);
      return send(res, 500, { error: "Could not create class" });
    }
  }

  if (!validated.id) return send(res, 400, { error: "Class id is required" });
  const ref = db.collection("categories").doc(validated.id);
  try {
    if (action === "update") {
      const updated = await db.runTransaction(async (tx) => {
        const snapshot = await tx.get(ref);
        if (!snapshot.exists || snapshot.data()?.ownerUid !== actor.uid) throw new Error("CLASS_NOT_OWNED");
        tx.update(ref, { name: validated.name, icon: validated.icon, updatedAt: FieldValue.serverTimestamp() });
        return { id: ref.id, name: validated.name, icon: validated.icon, ownerUid: actor.uid };
      });
      return send(res, 200, { ok: true, class: updated });
    }
    if (action === "delete") {
      await db.runTransaction(async (tx) => {
        const snapshot = await tx.get(ref);
        if (!snapshot.exists || snapshot.data()?.ownerUid !== actor.uid) throw new Error("CLASS_NOT_OWNED");
        const [students, quizzes, materials] = await Promise.all([
          tx.get(db.collection("users").where("classId", "==", ref.id).limit(1)),
          tx.get(db.collection("quizzes").where("categoryId", "==", ref.id).limit(1)),
          tx.get(db.collection("class_materials").where("classId", "==", ref.id).limit(1))
        ]);
        if (!students.empty || !quizzes.empty || !materials.empty) throw new Error("CLASS_NOT_EMPTY");
        tx.delete(ref);
      });
      return send(res, 200, { ok: true, deletedId: ref.id });
    }
    return send(res, 400, { error: "Unknown class action" });
  } catch (error) {
    if (error.message === "CLASS_NOT_OWNED") return send(res, 404, { error: "Class not found" });
    if (error.message === "CLASS_NOT_EMPTY") return send(res, 409, { error: "Class still has students, quizzes or materials" });
    console.error("teacherClasses mutation failed", error);
    return send(res, 500, { error: "Could not update class" });
  }
}

export const changeOwnPassword = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;
  const actor = await requireActor(req, ["admin", "teacher", "student"], "changeOwnPassword");
  if (actor.error) return send(res, actor.status, { error: actor.error });

  const newPassword = String(input.newPassword ?? "");
  if (newPassword.length < 8 || newPassword.length > 128) {
    return send(res, 400, { error: "Password must be between 8 and 128 characters" });
  }
  const authAgeSeconds = Math.floor(Date.now() / 1000) - Number(actor.authTime || 0);
  if (!Number.isFinite(authAgeSeconds) || authAgeSeconds < 0 || authAgeSeconds > 300) {
    return send(res, 401, { error: "Please reauthenticate before changing your password" });
  }

  try {
    await auth.updateUser(actor.uid, { password: newPassword });
    await db.collection("users").doc(actor.uid).update({
      mustChangePassword: false,
      passwordChangedAt: FieldValue.serverTimestamp()
    });
    return send(res, 200, { ok: true, mustChangePassword: false });
  } catch (error) {
    console.error("changeOwnPassword failed", error);
    return send(res, 500, { error: "Could not change password" });
  }
});

export const teacherClasses = onRequest(handleTeacherClasses);

export const moveStudentToClass = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;
  const actor = await requireActor(req, ["teacher"], "moveStudentToClass");
  if (actor.error) return send(res, actor.status, { error: actor.error });

  const studentUid = String(input.studentUid ?? "").trim();
  const classId = String(input.classId ?? "").trim();
  if (!studentUid || studentUid.length > 128 || !CLASS_ID_PATTERN.test(classId)) {
    return send(res, 400, { error: "Invalid student or class id" });
  }

  try {
    await db.runTransaction(async (tx) => {
      const studentRef = db.collection("users").doc(studentUid);
      const classRef = db.collection("categories").doc(classId);
      const [studentSnap, classSnap] = await Promise.all([tx.get(studentRef), tx.get(classRef)]);
      const student = studentSnap.exists ? studentSnap.data() : null;
      const targetClass = classSnap.exists ? classSnap.data() : null;
      if (!student || student.role !== "student" || student.status !== "active" ||
          student.createdBy !== actor.uid || student.teacherUid !== actor.uid) {
        throw new Error("STUDENT_NOT_MANAGED");
      }
      if (!targetClass || targetClass.ownerUid !== actor.uid) throw new Error("CLASS_NOT_OWNED");
      if (student.classId && student.classId !== classId) {
        const oldClassRef = db.collection("categories").doc(String(student.classId));
        const oldClassSnap = await tx.get(oldClassRef);
        if (oldClassSnap.exists && oldClassSnap.data()?.ownerUid === actor.uid) {
          tx.update(oldClassRef, { studentProvisioningVersion: FieldValue.increment(1) });
        }
      }
      tx.update(classRef, { studentProvisioningVersion: FieldValue.increment(1) });
      tx.update(studentRef, {
        classId,
        teacherUid: actor.uid,
        updatedAt: FieldValue.serverTimestamp()
      });
    });
    return send(res, 200, { ok: true, studentUid, classId });
  } catch (error) {
    if (error.message === "STUDENT_NOT_MANAGED" || error.message === "CLASS_NOT_OWNED") {
      return send(res, 404, { error: "Student or class not found in your managed records" });
    }
    console.error("moveStudentToClass failed", error);
    return send(res, 500, { error: "Could not move student" });
  }
});

export const health = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
  try {
    await db.collection("_system").doc("health").get();
    return send(res, 200, { ok: true, firebase: "connected", region: REGION });
  } catch (error) {
    console.error("Health check failed", error);
    return send(res, 503, { ok: false, firebase: "unavailable" });
  }
});

// Lists only active student profiles created and managed by the signed-in teacher.
export const teacherStudents = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });

  const actor = await requireActor(req, ["teacher"], "teacherStudents");
  if (actor.error) return send(res, actor.status, { error: actor.error });

  const rawLimit = req.query.limit == null ? "50" : String(req.query.limit);
  if (!/^\d{1,3}$/.test(rawLimit)) return send(res, 400, { error: "Invalid limit" });
  const limit = Number(rawLimit);
  if (limit < 1 || limit > 100) return send(res, 400, { error: "Limit must be between 1 and 100" });

  const classId = req.query.classId == null ? null : String(req.query.classId).trim();
  if (classId !== null) {
    if (!CLASS_ID_PATTERN.test(classId)) return send(res, 400, { error: "Invalid class id" });
    const classSnap = await db.collection("categories").doc(classId).get();
    if (!classSnap.exists || classSnap.data()?.ownerUid !== actor.uid) {
      return send(res, 404, { error: "Class not found" });
    }
  }

  const cursor = req.query.cursor == null ? null : String(req.query.cursor).trim();
  if (cursor !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(cursor)) {
    return send(res, 400, { error: "Invalid cursor" });
  }

  try {
    let query = db.collection("users")
      .where("teacherUid", "==", actor.uid)
      .orderBy(FieldPath.documentId());
    let pageCursor = null;
    if (cursor) {
      const cursorSnap = await db.collection("users").doc(cursor).get();
      if (!cursorSnap.exists || cursorSnap.data()?.teacherUid !== actor.uid) {
        return send(res, 400, { error: "Invalid cursor" });
      }
      pageCursor = cursorSnap;
    }

    const students = [];
    let scanned = 0;
    let hasMore = false;
    let lastScanned = pageCursor;
    let lastReturnedDoc = null;
    while (students.length <= limit) {
      let pageQuery = query.limit(200);
      if (lastScanned) pageQuery = pageQuery.startAfter(lastScanned);
      const page = await pageQuery.get();
      if (page.empty) break;
      scanned += page.size;
      lastScanned = page.docs[page.docs.length - 1];
      for (const doc of page.docs) {
        const student = doc.data();
        if (student.role !== "student" || student.status !== "active" ||
            student.createdBy !== actor.uid || (classId && student.classId !== classId)) continue;
        students.push({
          uid: doc.id,
          username: student.username || "",
          name: student.name || student.fullName || "",
          classId: student.classId || null,
          mustChangePassword: student.mustChangePassword === true
        });
        if (students.length <= limit) lastReturnedDoc = doc;
        if (students.length > limit) break;
      }
      if (students.length > limit) {
        hasMore = true;
        break;
      }
      if (page.size < 200) break;
    }

    const pageStudents = students.slice(0, limit);
    return send(res, 200, {
      ok: true,
      students: pageStudents,
      limit,
      scanned,
      nextCursor: hasMore && lastReturnedDoc ? lastReturnedDoc.id : null
    });
  } catch (error) {
    console.error("teacherStudents failed", error);
    return send(res, 500, { error: "Could not list students" });
  }
});

const QUESTION_ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/;
const OPTION_KEYS = ["A", "B", "C", "D"];

export function validateQuizInput(input) {
  const title = String(input.title ?? "").trim();
  const categoryId = String(input.categoryId ?? "").trim();
  const duration = Number(input.duration);
  const rawQuestions = input.questions;
  if (!title || title.length > 160) return { error: "Quiz title must be 1–160 characters" };
  if (!CLASS_ID_PATTERN.test(categoryId)) return { error: "Invalid category id" };
  if (!Number.isInteger(duration) || duration < 1 || duration > 300) {
    return { error: "Duration must be between 1 and 300 minutes" };
  }
  if (!Array.isArray(rawQuestions) || rawQuestions.length < 1 || rawQuestions.length > 100) {
    return { error: "Quiz must contain 1–100 questions" };
  }

  const seen = new Set();
  const questions = [];
  for (let i = 0; i < rawQuestions.length; i++) {
    const q = rawQuestions[i] || {};
    const id = String(q.id ?? "q_" + (i + 1)).trim();
    const prompt = String(q.text ?? q.question ?? q.prompt ?? "").trim();
    const options = q.options && typeof q.options === "object" && !Array.isArray(q.options) ? q.options : null;
    const answer = String(q.answer ?? q.correctAnswer ?? "").trim().toUpperCase();
    if (!QUESTION_ID_PATTERN.test(id) || seen.has(id)) return { error: "Invalid or duplicate question id" };
    if (!prompt || prompt.length > 5000) return { error: "Invalid question text" };
    if (!options || !OPTION_KEYS.every((key) => typeof options[key] === "string" && options[key].trim().length > 0 && options[key].length <= 2000)) {
      return { error: "Each question must have four non-empty options A–D" };
    }
    if (!OPTION_KEYS.includes(answer)) return { error: "Each question must have a valid answer A–D" };
    seen.add(id);
    questions.push({
      id,
      publicData: {
        id,
        text: prompt,
        options: Object.fromEntries(OPTION_KEYS.map((key) => [key, options[key]])),
        image: typeof q.image === "string" && q.image.length <= 2000 ? q.image : null,
        order: i + 1
      },
      answer,
      explanation: typeof q.explanation === "string" ? q.explanation.slice(0, 3000) : ""
    });
  }
  return { title, categoryId, duration, questions };
}

export const createTeacherQuiz = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;
  const actor = await requireActor(req, ["teacher"], "createTeacherQuiz");
  if (actor.error) return send(res, actor.status, { error: actor.error });

  const validated = validateQuizInput(input);
  if (validated.error) return send(res, 400, { error: validated.error });

  const classRef = db.collection("categories").doc(validated.categoryId);
  const quizRef = db.collection("quizzes").doc();
  try {
    await db.runTransaction(async (tx) => {
      const classSnap = await tx.get(classRef);
      if (!classSnap.exists || classSnap.data()?.ownerUid !== actor.uid) {
        throw new Error("CLASS_NOT_OWNED");
      }
      tx.update(classRef, { quizProvisioningVersion: FieldValue.increment(1) });
      tx.create(quizRef, {
        id: quizRef.id,
        title: validated.title,
        categoryId: validated.categoryId,
        duration: validated.duration,
        teacherUid: actor.uid,
        ownerUid: actor.uid,
        published: true,
        questionCount: validated.questions.length,
        subject: String(input.subject ?? "").trim().slice(0, 80),
        shuffleQuestions: input.shuffleQuestions !== false,
        shuffleOptions: input.shuffleOptions !== false,
        schemaVersion: 2,
        hasAttempts: false,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      for (const q of validated.questions) {
        tx.create(quizRef.collection("questions").doc(q.id), q.publicData);
        tx.create(db.collection("answer_keys").doc(quizRef.id).collection("items").doc(q.id), {
          answer: q.answer,
          explanation: q.explanation
        });
      }
    });
    return send(res, 201, {
      ok: true,
      quiz: {
        id: quizRef.id,
        title: validated.title,
        categoryId: validated.categoryId,
        duration: validated.duration,
        questionCount: validated.questions.length,
        subject: String(input.subject ?? "").trim().slice(0, 80),
        schemaVersion: 2
      }
    });
  } catch (error) {
    if (error.message === "CLASS_NOT_OWNED") return send(res, 404, { error: "Class not found" });
    console.error("createTeacherQuiz failed", error);
    return send(res, 500, { error: "Could not create quiz" });
  }
});

// Returns only quiz metadata owned by the signed-in teacher; answer keys are never queried.
export const teacherQuizzes = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
  const actor = await requireActor(req, ["teacher"], "teacherQuizzes");
  if (actor.error) return send(res, actor.status, { error: actor.error });

  const rawLimit = req.query.limit == null ? "50" : String(req.query.limit);
  if (!/^\d{1,3}$/.test(rawLimit)) return send(res, 400, { error: "Invalid limit" });
  const limit = Number(rawLimit);
  if (limit < 1 || limit > 100) return send(res, 400, { error: "Limit must be between 1 and 100" });
  const cursor = req.query.cursor == null ? null : String(req.query.cursor).trim();
  if (cursor !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(cursor)) {
    return send(res, 400, { error: "Invalid cursor" });
  }
  const classId = req.query.classId == null ? null : String(req.query.classId).trim();

  try {
    if (classId) {
      const classSnap = await db.collection("categories").doc(classId).get();
      if (!classSnap.exists || classSnap.data()?.ownerUid !== actor.uid) {
        return send(res, 404, { error: "Class not found" });
      }
    }
    let query = db.collection("quizzes")
      .where("teacherUid", "==", actor.uid)
      .orderBy("updatedAt", "desc")
      .orderBy(FieldPath.documentId(), "desc")
      .limit(limit);
    if (classId) query = query.where("categoryId", "==", classId);
    if (cursor) {
      const cursorSnap = await db.collection("quizzes").doc(cursor).get();
      if (!cursorSnap.exists || cursorSnap.data()?.teacherUid !== actor.uid ||
          (classId && cursorSnap.data()?.categoryId !== classId)) {
        return send(res, 400, { error: "Invalid cursor" });
      }
      query = query.startAfter(cursorSnap);
    }
    const snapshot = await query.get();
    const quizzes = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        title: data.title || "",
        categoryId: data.categoryId || null,
        duration: data.duration || null,
        questionCount: data.questionCount || 0,
        subject: data.subject || "",
        published: data.published === true,
        hasAttempts: data.hasAttempts === true,
        updatedAt: data.updatedAt?.toDate?.().toISOString?.() || null,
        schemaVersion: data.schemaVersion || 1
      };
    });
    return send(res, 200, {
      ok: true,
      quizzes,
      nextCursor: snapshot.size === limit ? snapshot.docs[snapshot.docs.length - 1].id : null
    });
  } catch (error) {
    console.error("teacherQuizzes failed", error);
    return send(res, 500, { error: "Could not list quizzes" });
  }
});


export function validateTeacherQuizMutation(input) {
  const action = String(input.action ?? "").trim();
  if (!["update", "publish", "unpublish"].includes(action)) {
    return { error: "Unknown quiz action" };
  }
  if (action === "update") {
    const title = String(input.title ?? "").trim();
    const duration = Number(input.duration);
    if (!title || title.length > 160) return { error: "Quiz title must be 1–160 characters" };
    if (!Number.isInteger(duration) || duration < 1 || duration > 300) {
      return { error: "Duration must be between 1 and 300 minutes" };
    }
    return { action, title, duration };
  }
  return { action };
}

// Metadata and publication changes are supported. Deletion is intentionally disabled:
// attempts may be created concurrently, and historical submissions must remain available.
export const manageTeacherQuiz = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;
  const actor = await requireActor(req, ["teacher"], "manageTeacherQuiz");
  if (actor.error) return send(res, actor.status, { error: actor.error });

  const quizId = String(input.quizId ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(quizId)) {
    return send(res, 400, { error: "Invalid quiz id" });
  }
  const validated = validateTeacherQuizMutation(input);
  if (validated.error) return send(res, 400, { error: validated.error });

  const quizRef = db.collection("quizzes").doc(quizId);
  try {
    const result = await db.runTransaction(async (tx) => {
      const quizSnap = await tx.get(quizRef);
      if (!quizSnap.exists || quizSnap.data()?.teacherUid !== actor.uid) {
        throw new Error("QUIZ_NOT_OWNED");
      }
      if (quizSnap.data()?.schemaVersion !== 2) throw new Error("LEGACY_QUIZ_UNSUPPORTED");

      if (validated.action === "update") {
        if (validated.duration !== quizSnap.data()?.duration) {
          const [attempts, submissions] = await Promise.all([
            tx.get(db.collection("quiz_attempts").where("quizId", "==", quizId).limit(1)),
            tx.get(db.collection("submissions").where("quizId", "==", quizId).limit(1))
          ]);
          if (quizSnap.data()?.hasAttempts === true || !attempts.empty || !submissions.empty) {
            throw new Error("QUIZ_HAS_ATTEMPTS");
          }
        }
        tx.update(quizRef, {
          title: validated.title,
          duration: validated.duration,
          updatedAt: FieldValue.serverTimestamp()
        });
        return { action: "updated", quizId, title: validated.title, duration: validated.duration };
      }
      const published = validated.action === "publish";
      if (!published) {
        const activeAttempts = await tx.get(db.collection("quiz_attempts")
          .where("quizId", "==", quizId)
          .where("status", "==", "in_progress")
          .limit(1));
        if (!activeAttempts.empty) throw new Error("QUIZ_HAS_ACTIVE_ATTEMPTS");
      }
      tx.update(quizRef, { published, updatedAt: FieldValue.serverTimestamp() });
      return { action: published ? "published" : "unpublished", quizId, published };
    });
    return send(res, 200, { ok: true, ...result });
  } catch (error) {
    if (error.message === "QUIZ_NOT_OWNED") return send(res, 404, { error: "Quiz not found" });
    if (error.message === "LEGACY_QUIZ_UNSUPPORTED") return send(res, 409, { error: "Legacy quiz must be migrated before it can be managed here" });
    if (error.message === "QUIZ_HAS_ATTEMPTS") return send(res, 409, { error: "Quiz duration cannot change after a student has started an attempt" });
    if (error.message === "QUIZ_HAS_ACTIVE_ATTEMPTS") return send(res, 409, { error: "Quiz cannot be unpublished while a student attempt is still in progress" });
    console.error("manageTeacherQuiz failed", error);
    return send(res, 500, { error: "Could not manage quiz" });
  }
});

export const getTeacherQuiz = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
  const actor = await requireActor(req, ["teacher"], "getTeacherQuiz");
  if (actor.error) return send(res, actor.status, { error: actor.error });
  const quizId = String(req.query.quizId ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(quizId)) return send(res, 400, { error: "Invalid quiz id" });
  try {
    const quizRef = db.collection("quizzes").doc(quizId);
    const quizSnap = await quizRef.get();
    if (!quizSnap.exists || quizSnap.data()?.teacherUid !== actor.uid) {
      return send(res, 404, { error: "Quiz not found" });
    }
    const quiz = quizSnap.data();
    if (quiz.schemaVersion !== 2) return send(res, 409, { error: "Legacy quiz must be migrated first" });
    const classSnap = await db.collection("categories").doc(String(quiz.categoryId || "")).get();
    if (!classSnap.exists || classSnap.data()?.ownerUid !== actor.uid) {
      return send(res, 404, { error: "Quiz class not found" });
    }
    const questionsSnap = await quizRef.collection("questions").orderBy("order").limit(100).get();
    if (questionsSnap.empty || questionsSnap.size !== quiz.questionCount) {
      return send(res, 409, { error: "Quiz question data is incomplete" });
    }
    const keyRefs = questionsSnap.docs.map(doc =>
      db.collection("answer_keys").doc(quizId).collection("items").doc(doc.id)
    );
    const keys = keyRefs.length ? await db.getAll(...keyRefs) : [];
    const questions = questionsSnap.docs.map((doc, index) => {
      const question = doc.data();
      const key = keys[index];
      if (!key?.exists) throw new Error("ANSWER_KEY_INCOMPLETE");
      return {
        id: doc.id,
        text: question.text || "",
        options: question.options || {},
        image: question.image || null,
        answer: key.data().answer || "",
        explanation: key.data().explanation || "",
        questionNumber: question.order || index + 1
      };
    });
    return send(res, 200, {
      ok: true,
      quiz: {
        id: quizId,
        title: quiz.title || "",
        categoryId: quiz.categoryId || "",
        teacherUid: actor.uid,
        ownerUid: actor.uid,
        duration: quiz.duration || 15,
        subject: quiz.subject || "",
        shuffleQuestions: quiz.shuffleQuestions !== false,
        shuffleOptions: quiz.shuffleOptions !== false,
        published: quiz.published === true,
        hasAttempts: quiz.hasAttempts === true,
        schemaVersion: 2,
        questions
      }
    });
  } catch (error) {
    if (error.message === "ANSWER_KEY_INCOMPLETE") return send(res, 409, { error: "Quiz answer key is incomplete" });
    console.error("getTeacherQuiz failed", error);
    return send(res, 500, { error: "Could not load teacher quiz" });
  }
});

export const updateTeacherQuiz = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;
  const actor = await requireActor(req, ["teacher"], "updateTeacherQuiz");
  if (actor.error) return send(res, actor.status, { error: actor.error });
  const quizId = String(input.quizId ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(quizId)) return send(res, 400, { error: "Invalid quiz id" });
  const validated = validateQuizInput(input);
  if (validated.error) return send(res, 400, { error: validated.error });

  const quizRef = db.collection("quizzes").doc(quizId);
  const classRef = db.collection("categories").doc(validated.categoryId);
  try {
    await db.runTransaction(async (tx) => {
      const [quizSnap, classSnap, oldQuestions, oldKeys, attempts, submissions] = await Promise.all([
        tx.get(quizRef),
        tx.get(classRef),
        tx.get(quizRef.collection("questions").limit(100)),
        tx.get(db.collection("answer_keys").doc(quizId).collection("items").limit(100)),
        tx.get(db.collection("quiz_attempts").where("quizId", "==", quizId).limit(1)),
        tx.get(db.collection("submissions").where("quizId", "==", quizId).limit(1))
      ]);
      const oldCategoryId = quizSnap.exists ? quizSnap.data()?.categoryId : null;
      const oldClassRef = oldCategoryId && oldCategoryId !== validated.categoryId
        ? db.collection("categories").doc(String(oldCategoryId)) : null;
      const oldClassSnap = oldClassRef ? await tx.get(oldClassRef) : null;
      if (!quizSnap.exists || quizSnap.data()?.teacherUid !== actor.uid) throw new Error("QUIZ_NOT_OWNED");
      if (quizSnap.data()?.schemaVersion !== 2) throw new Error("LEGACY_QUIZ_UNSUPPORTED");
      if (!classSnap.exists || classSnap.data()?.ownerUid !== actor.uid) throw new Error("CLASS_NOT_OWNED");
      if (quizSnap.data()?.hasAttempts === true || !attempts.empty || !submissions.empty) {
        throw new Error("QUIZ_HAS_HISTORY");
      }
      tx.update(classRef, { quizProvisioningVersion: FieldValue.increment(1) });
      if (oldClassRef && oldClassSnap?.exists && oldClassSnap.data()?.ownerUid === actor.uid) {
        tx.update(oldClassRef, { quizProvisioningVersion: FieldValue.increment(1) });
      }

      const newQuestionIds = new Set(validated.questions.map(question => question.id));
      for (const doc of oldQuestions.docs) if (!newQuestionIds.has(doc.id)) tx.delete(doc.ref);
      for (const doc of oldKeys.docs) if (!newQuestionIds.has(doc.id)) tx.delete(doc.ref);
      for (const question of validated.questions) {
        tx.set(quizRef.collection("questions").doc(question.id), question.publicData);
        tx.set(db.collection("answer_keys").doc(quizId).collection("items").doc(question.id), {
          answer: question.answer,
          explanation: question.explanation
        });
      }
      tx.update(quizRef, {
        title: validated.title,
        categoryId: validated.categoryId,
        duration: validated.duration,
        questionCount: validated.questions.length,
        subject: String(input.subject ?? "").trim().slice(0, 80),
        shuffleQuestions: input.shuffleQuestions !== false,
        shuffleOptions: input.shuffleOptions !== false,
        updatedAt: FieldValue.serverTimestamp()
      });
    });
    return send(res, 200, {
      ok: true,
      quiz: {
        id: quizId, title: validated.title, categoryId: validated.categoryId,
        duration: validated.duration, questionCount: validated.questions.length,
        subject: String(input.subject ?? "").trim().slice(0, 80), schemaVersion: 2
      }
    });
  } catch (error) {
    if (error.message === "QUIZ_NOT_OWNED") return send(res, 404, { error: "Quiz not found" });
    if (error.message === "LEGACY_QUIZ_UNSUPPORTED") return send(res, 409, { error: "Legacy quiz must be migrated first" });
    if (error.message === "CLASS_NOT_OWNED") return send(res, 404, { error: "Class not found" });
    if (error.message === "QUIZ_HAS_HISTORY") return send(res, 409, { error: "Quiz content cannot change after attempts or submissions exist" });
    console.error("updateTeacherQuiz failed", error);
    return send(res, 500, { error: "Could not update quiz" });
  }
});

export const getStudentQuiz = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
  const actor = await requireActor(req, ["student"], "getStudentQuiz");
  if (actor.error) return send(res, actor.status, { error: actor.error });

  const quizId = String(req.query.quizId ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(quizId)) return send(res, 400, { error: "Invalid quiz id" });

  try {
    const quizSnap = await db.collection("quizzes").doc(quizId).get();
    if (!quizSnap.exists) return send(res, 404, { error: "Quiz not found" });
    const quiz = quizSnap.data();
    if (quiz.categoryId !== actor.profile.classId ||
        quiz.teacherUid !== actor.profile.teacherUid) {
      return send(res, 404, { error: "Quiz not found" });
    }
    const assignedClass = await db.collection("categories").doc(String(actor.profile.classId || "")).get();
    if (!assignedClass.exists || assignedClass.data()?.ownerUid !== actor.profile.teacherUid) {
      return send(res, 404, { error: "Quiz not found" });
    }
    if (quiz.published !== true) {
      const activeAttempt = await db.collection("quiz_attempts").doc(`${quizId}__${actor.uid}`).get();
      const attempt = activeAttempt.exists ? activeAttempt.data() : null;
      if (!attempt || attempt.status !== "in_progress" ||
          !attempt.expiresAt || attempt.expiresAt.toMillis() <= Date.now()) {
        return send(res, 404, { error: "Quiz not found" });
      }
    }
    const questionsSnap = await db.collection("quizzes").doc(quizId)
      .collection("questions").orderBy("order").limit(100).get();
    const questions = questionsSnap.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        text: data.text || data.question,
        options: data.options,
        image: data.image || null,
        order: data.order
      };
    });
    return send(res, 200, {
      ok: true,
      quiz: {
        id: quizId,
        title: quiz.title,
        categoryId: quiz.categoryId,
        duration: quiz.duration,
        questionCount: questions.length,
        subject: quiz.subject || "",
        shuffleQuestions: quiz.shuffleQuestions !== false,
        shuffleOptions: quiz.shuffleOptions !== false,
        questions
      }
    });
  } catch (error) {
    console.error("getStudentQuiz failed", error);
    return send(res, 500, { error: "Could not load quiz" });
  }
});

export const startStudentQuiz = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;
  const actor = await requireActor(req, ["student"], "startStudentQuiz");
  if (actor.error) return send(res, actor.status, { error: actor.error });
  const quizId = String(input.quizId ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(quizId)) return send(res, 400, { error: "Invalid quiz id" });
  try {
    const quizRef = db.collection("quizzes").doc(quizId);
    const attemptId = `${quizId}__${actor.uid}`;
    const attemptRef = db.collection("quiz_attempts").doc(attemptId);
    const startedAt = Timestamp.now();
    const result = await db.runTransaction(async (tx) => {
      const [existing, quizSnap] = await Promise.all([tx.get(attemptRef), tx.get(quizRef)]);
      if (!quizSnap.exists) throw new Error("QUIZ_NOT_AVAILABLE");
      const quiz = quizSnap.data();
      if (quiz.categoryId !== actor.profile.classId || quiz.teacherUid !== actor.profile.teacherUid ||
          !Number.isInteger(quiz.duration) || quiz.duration < 1 || quiz.duration > 300) {
        throw new Error("QUIZ_NOT_AVAILABLE");
      }
      if (existing.exists) {
        const data = existing.data();
        if (data.studentUid !== actor.uid || data.quizId !== quizId) {
          throw new Error("ATTEMPT_ID_CONFLICT");
        }
        if (data.status === "submitted") throw new Error("ATTEMPT_ALREADY_SUBMITTED");
        if (data.status === "expired") return { expired: true };
        if (data.status !== "in_progress") throw new Error("ATTEMPT_ID_CONFLICT");
        if (!data.expiresAt || data.expiresAt.toMillis() <= startedAt.toMillis()) {
          if (data.status !== "expired") tx.update(attemptRef, { status: "expired" });
          return { expired: true };
        }
        return {
          id: attemptRef.id, quizId,
          startedAt: data.startedAt.toDate().toISOString(),
          expiresAt: data.expiresAt.toDate().toISOString(),
          durationMinutes: data.durationMinutes,
          resumed: true
        };
      }
      if (quiz.published !== true) throw new Error("QUIZ_NOT_AVAILABLE");
      const priorSubmissions = await tx.get(db.collection("submissions")
        .where("studentUid", "==", actor.uid)
        .where("quizId", "==", quizId)
        .limit(1));
      if (!priorSubmissions.empty) throw new Error("ATTEMPT_ALREADY_SUBMITTED");
      const expiresAt = Timestamp.fromMillis(startedAt.toMillis() + quiz.duration * 60000);
      tx.create(attemptRef, {
        id: attemptRef.id, quizId, studentUid: actor.uid,
        teacherUid: quiz.teacherUid, categoryId: quiz.categoryId,
        status: "in_progress", startedAt, expiresAt,
        durationMinutes: quiz.duration, createdAt: FieldValue.serverTimestamp()
      });
      tx.update(quizRef, { hasAttempts: true });
      return {
        id: attemptRef.id, quizId,
        startedAt: startedAt.toDate().toISOString(),
        expiresAt: expiresAt.toDate().toISOString(),
        durationMinutes: quiz.duration,
        resumed: false
      };
    });
    if (result.expired) return send(res, 409, { error: "This quiz attempt has expired" });
    return send(res, result.resumed ? 200 : 201, { ok: true, attempt: result });
  } catch (error) {
    if (error.message === "ATTEMPT_ALREADY_SUBMITTED") return send(res, 409, { error: "This quiz attempt has already been submitted" });
    if (error.message === "ATTEMPT_EXPIRED") return send(res, 409, { error: "This quiz attempt has expired" });
    if (error.message === "ATTEMPT_ID_CONFLICT") return send(res, 409, { error: "Quiz attempt conflict" });
    if (error.message === "QUIZ_NOT_AVAILABLE") return send(res, 404, { error: "Quiz not found or is not available" });
    console.error("startStudentQuiz failed", error);
    return send(res, 500, { error: "Could not start quiz" });
  }
});

export function validateSubmissionInput(input, questionIds) {
  const quizId = String(input.quizId ?? "").trim();
  const answers = input.answers;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(quizId) ||
      !answers || typeof answers !== "object" || Array.isArray(answers) ||
      Object.keys(answers).length > 100) {
    return { error: "Invalid submission" };
  }

  const allowedIds = new Set(questionIds);
  const submittedIds = Object.keys(answers);
  if (submittedIds.some((id) => !allowedIds.has(id))) {
    return { error: "Submission contains unknown question ids" };
  }

  const safeAnswers = {};
  for (const id of questionIds) {
    const raw = answers[id] ?? "";
    if (typeof raw !== "string") return { error: "Each answer must be a string" };
    const selected = raw.trim().toUpperCase();
    if (selected !== "" && !OPTION_KEYS.includes(selected)) {
      return { error: "Each answer must be empty or A–D" };
    }
    safeAnswers[id] = selected;
  }

  return { quizId, safeAnswers };
}

export const submitStudentQuiz = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;
  const actor = await requireActor(req, ["student"], "submitStudentQuiz");
  if (actor.error) return send(res, actor.status, { error: actor.error });

  const quizId = String(input.quizId ?? "").trim();
  const attemptId = String(input.attemptId ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(quizId) ||
      attemptId !== `${quizId}__${actor.uid}`) {
    return send(res, 400, { error: "Invalid submission or missing attempt id" });
  }

  try {
    const attemptRef = db.collection("quiz_attempts").doc(attemptId);
    const attemptSnap = await attemptRef.get();
    if (!attemptSnap.exists) return send(res, 404, { error: "Quiz attempt not found" });
    const attempt = attemptSnap.data();
    if (attempt.quizId !== quizId || attempt.studentUid !== actor.uid ||
        attempt.teacherUid !== actor.profile.teacherUid ||
        attempt.categoryId !== actor.profile.classId || attempt.status !== "in_progress") {
      return send(res, 409, { error: "Quiz attempt is invalid or already submitted" });
    }
    const now = Timestamp.now();
    if (!attempt.expiresAt || now.toMillis() > attempt.expiresAt.toMillis()) {
      return send(res, 409, { error: "Quiz attempt has expired" });
    }
    const quizRef = db.collection("quizzes").doc(quizId);
    const quizSnap = await quizRef.get();
    if (!quizSnap.exists) return send(res, 404, { error: "Quiz not found" });
    const quiz = quizSnap.data();
    if (quiz.categoryId !== actor.profile.classId ||
        quiz.teacherUid !== actor.profile.teacherUid) {
      return send(res, 404, { error: "Quiz not found" });
    }

    const questionsSnap = await quizRef.collection("questions").orderBy("order").limit(100).get();
    if (questionsSnap.empty || questionsSnap.size !== quiz.questionCount) {
      return send(res, 409, { error: "Quiz question data is incomplete" });
    }
    const validatedSubmission = validateSubmissionInput(input, questionsSnap.docs.map((doc) => doc.id));
    if (validatedSubmission.error) return send(res, 400, { error: validatedSubmission.error });
    const { safeAnswers: submittedAnswers } = validatedSubmission;

    const keyRefs = questionsSnap.docs.map((doc) =>
      db.collection("answer_keys").doc(quizId).collection("items").doc(doc.id)
    );
    const keySnaps = await db.getAll(...keyRefs);
    let correctCount = 0;
    const safeAnswers = {};
    const review = [];
    for (let i = 0; i < questionsSnap.docs.length; i++) {
      const questionDoc = questionsSnap.docs[i];
      const question = questionDoc.data();
      const keySnap = keySnaps[i];
      if (!keySnap.exists) return send(res, 409, { error: "Quiz answer key is incomplete" });
      const validSelected = submittedAnswers[questionDoc.id];
      if (validSelected && validSelected === keySnap.data().answer) correctCount++;
      safeAnswers[questionDoc.id] = validSelected;
      review.push({
        questionId: questionDoc.id,
        selected: validSelected,
        correct: validSelected !== "" && validSelected === keySnap.data().answer,
        correctAnswer: keySnap.data().answer
      });
    }

    const totalQuestions = questionsSnap.size;
    const score = Math.round((correctCount / totalQuestions) * 1000) / 1000 * 10;
    const submissionRef = db.collection("submissions").doc(randomUUID());
    let serverElapsedSec = 0;
    await db.runTransaction(async (tx) => {
      const freshAttempt = await tx.get(attemptRef);
      const freshData = freshAttempt.exists ? freshAttempt.data() : null;
      if (!freshData || freshData.status !== "in_progress" ||
          freshData.studentUid !== actor.uid || freshData.quizId !== quizId) {
        throw new Error("ATTEMPT_ALREADY_USED");
      }
      const commitCheckTime = Timestamp.now();
      if (!freshData.expiresAt || commitCheckTime.toMillis() > freshData.expiresAt.toMillis()) {
        throw new Error("ATTEMPT_EXPIRED");
      }
      serverElapsedSec = Math.max(0, Math.floor((commitCheckTime.toMillis() - freshData.startedAt.toMillis()) / 1000));
      tx.create(submissionRef, {
        id: submissionRef.id,
        quizId,
        quizTitle: quiz.title,
        categoryId: quiz.categoryId,
        teacherUid: quiz.teacherUid,
        studentUid: actor.uid,
        username: actor.profile.username || "",
        studentName: actor.profile.name || actor.profile.fullName || "",
        score,
        correctCount,
        wrongCount: totalQuestions - correctCount,
        totalQuestions,
        timeTakenSec: serverElapsedSec,
        timeTakenSource: "server-attempt-clock",
        userAnswers: submittedAnswers,
        questionsSnapshot: questionsSnap.docs.map((doc) => {
          const q = doc.data();
          return {
            id: doc.id,
            text: q.text || q.question || "",
            options: q.options || {},
            image: q.image || null,
            order: q.order || 0
          };
        }),
        review,
        submittedAt: FieldValue.serverTimestamp(),
        gradingVersion: 1
      });
      tx.update(attemptRef, {
        status: "submitted",
        submittedAt: FieldValue.serverTimestamp(),
        submissionId: submissionRef.id
      });
    });
    return send(res, 201, {
      ok: true,
      submission: {
        id: submissionRef.id,
        quizId,
        score,
        correctCount,
        wrongCount: totalQuestions - correctCount,
        totalQuestions,
        timeTakenSec: serverElapsedSec,
        review
      }
    });
  } catch (error) {
    if (error.message === "ATTEMPT_ALREADY_USED") {
      return send(res, 409, { error: "Quiz attempt has already been submitted" });
    }
    if (error.message === "ATTEMPT_EXPIRED") {
      // Persist expiry after the grading transaction aborts; throwing inside a
      // Firestore transaction would roll back any status update made there.
      try {
        await db.runTransaction(async (tx) => {
          const freshAttempt = await tx.get(attemptRef);
          if (!freshAttempt.exists) return;
          const freshData = freshAttempt.data();
          if (freshData.status === "in_progress" &&
              freshData.studentUid === actor.uid &&
              freshData.quizId === quizId &&
              freshData.expiresAt &&
              Timestamp.now().toMillis() > freshData.expiresAt.toMillis()) {
            tx.update(attemptRef, { status: "expired", expiredAt: FieldValue.serverTimestamp() });
          }
        });
      } catch (expiryUpdateError) {
        console.error("Could not persist expired quiz attempt", expiryUpdateError);
      }
      return send(res, 409, { error: "Quiz attempt has expired" });
    }
    console.error("submitStudentQuiz failed", error);
    return send(res, 500, { error: "Could not submit quiz" });
  }
});

export function isServerVerifiedSubmission(data) {
  return data?.gradingVersion === 1 && data?.timeTakenSource === "server-attempt-clock";
}

// Lists only submissions belonging to quizzes owned by the signed-in teacher.
export const teacherSubmissions = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
  const actor = await requireActor(req, ["teacher"], "teacherSubmissions");
  if (actor.error) return send(res, actor.status, { error: actor.error });

  const rawLimit = req.query.limit == null ? "50" : String(req.query.limit);
  if (!/^\d{1,3}$/.test(rawLimit)) return send(res, 400, { error: "Invalid limit" });
  const limit = Number(rawLimit);
  if (limit < 1 || limit > 100) return send(res, 400, { error: "Limit must be between 1 and 100" });

  const quizId = req.query.quizId == null ? null : String(req.query.quizId).trim();
  const classId = req.query.classId == null ? null : String(req.query.classId).trim();
  const studentUid = req.query.studentUid == null ? null : String(req.query.studentUid).trim();
  const cursor = req.query.cursor == null ? null : String(req.query.cursor).trim();
  if (quizId !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(quizId)) return send(res, 400, { error: "Invalid quiz id" });
  if (classId !== null && !CLASS_ID_PATTERN.test(classId)) return send(res, 400, { error: "Invalid class id" });
  if (studentUid !== null && (studentUid.length < 1 || studentUid.length > 128)) return send(res, 400, { error: "Invalid student id" });
  if (cursor !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(cursor)) return send(res, 400, { error: "Invalid cursor" });

  try {
    if (classId) {
      const classSnap = await db.collection("categories").doc(classId).get();
      if (!classSnap.exists || classSnap.data()?.ownerUid !== actor.uid) return send(res, 404, { error: "Class not found" });
    }
    if (quizId) {
      const quizSnap = await db.collection("quizzes").doc(quizId).get();
      if (!quizSnap.exists || quizSnap.data()?.teacherUid !== actor.uid ||
          (classId && quizSnap.data()?.categoryId !== classId)) {
        return send(res, 404, { error: "Quiz not found" });
      }
    }
    if (studentUid) {
      const studentSnap = await db.collection("users").doc(studentUid).get();
      const student = studentSnap.exists ? studentSnap.data() : null;
      if (!student || student.role !== "student" || student.teacherUid !== actor.uid ||
          student.createdBy !== actor.uid || (classId && student.classId !== classId)) {
        return send(res, 404, { error: "Student not found" });
      }
    }

    let query = db.collection("submissions")
      .where("teacherUid", "==", actor.uid)
      .orderBy("submittedAt", "desc")
      .orderBy(FieldPath.documentId(), "desc")
      .limit(limit);
    if (quizId) query = query.where("quizId", "==", quizId);
    if (classId) query = query.where("categoryId", "==", classId);
    if (studentUid) query = query.where("studentUid", "==", studentUid);
    if (cursor) {
      const cursorSnap = await db.collection("submissions").doc(cursor).get();
      const row = cursorSnap.exists ? cursorSnap.data() : null;
      if (!row || row.teacherUid !== actor.uid ||
          (quizId && row.quizId !== quizId) ||
          (classId && row.categoryId !== classId) ||
          (studentUid && row.studentUid !== studentUid)) {
        return send(res, 400, { error: "Invalid cursor" });
      }
      query = query.startAfter(cursorSnap);
    }

    const snapshot = await query.get();
    const rawSubmissionDocs = snapshot.docs;
    const quizIds = [...new Set(rawSubmissionDocs.map(doc => String(doc.data().quizId || "")).filter(Boolean))];
    const studentIds = [...new Set(rawSubmissionDocs.map(doc => String(doc.data().studentUid || "")).filter(Boolean))];
    const quizRefs = quizIds.map(id => db.collection("quizzes").doc(id));
    const studentRefs = studentIds.map(id => db.collection("users").doc(id));
    const [quizSnaps, studentSnaps] = await Promise.all([
      quizRefs.length ? db.getAll(...quizRefs) : Promise.resolve([]),
      studentRefs.length ? db.getAll(...studentRefs) : Promise.resolve([])
    ]);
    const quizById = new Map(quizSnaps.map(snap => [snap.id, snap]));
    const studentById = new Map(studentSnaps.map(snap => [snap.id, snap]));
    const submissionDocs = rawSubmissionDocs.filter(doc => {
      const data = doc.data();
      const quiz = quizById.get(String(data.quizId || ""));
      const student = studentById.get(String(data.studentUid || ""));
      return quiz?.exists && quiz.data()?.teacherUid === actor.uid &&
        quiz.data()?.categoryId === data.categoryId &&
        student?.exists && student.data()?.role === "student" &&
        student.data()?.teacherUid === actor.uid &&
        student.data()?.createdBy === actor.uid &&
        student.data()?.classId === data.categoryId;
    });
    const ownedClassIds = [...new Set(submissionDocs.map(doc => String(doc.data().categoryId || "")).filter(Boolean))];
    const classRefs = ownedClassIds.map(id => db.collection("categories").doc(id));
    const classSnaps = classRefs.length ? await db.getAll(...classRefs) : [];
    const validClassIds = new Set(
      classSnaps.filter(snap => snap.exists && snap.data()?.ownerUid === actor.uid).map(snap => snap.id)
    );
    const submissions = submissionDocs.filter(doc => validClassIds.has(String(doc.data().categoryId || ""))).map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        quizId: data.quizId || null,
        quizTitle: data.quizTitle || "",
        categoryId: data.categoryId || null,
        studentUid: data.studentUid || null,
        studentName: data.studentName || "",
        username: data.username || "",
        score: typeof data.score === "number" ? data.score : null,
        correctCount: Number(data.correctCount || 0),
        wrongCount: Number(data.wrongCount || 0),
        totalQuestions: Number(data.totalQuestions || 0),
        timeTakenSec: Number(data.timeTakenSec || 0),
        gradingVersion: Number.isInteger(data.gradingVersion) ? data.gradingVersion : 0,
        verifiedByServer: isServerVerifiedSubmission(data),
        submittedAt: data.submittedAt?.toDate?.().toISOString?.() || (typeof data.submittedAt === "string" ? data.submittedAt : null),
        questionsSnapshot: Array.isArray(data.questionsSnapshot) ? data.questionsSnapshot.slice(0, 100).map((q) => ({
          id: typeof q?.id === "string" ? q.id : "",
          text: typeof q?.text === "string" ? q.text.slice(0, 5000) : "",
          options: q?.options && typeof q.options === "object" ? Object.fromEntries(
            OPTION_KEYS.map((key) => [key, typeof q.options[key] === "string" ? q.options[key].slice(0, 2000) : ""])
          ) : {},
          image: typeof q?.image === "string" ? q.image.slice(0, 2000) : null
        })) : [],
        userAnswers: data.userAnswers && typeof data.userAnswers === "object" ? Object.fromEntries(
          Object.entries(data.userAnswers).slice(0, 100).map(([id, selected]) => [id, OPTION_KEYS.includes(selected) ? selected : ""])
        ) : {},
        review: Array.isArray(data.review) ? data.review.slice(0, 100).map((item) => ({
          questionId: typeof item?.questionId === "string" ? item.questionId : "",
          selected: OPTION_KEYS.includes(item?.selected) ? item.selected : "",
          correct: item?.correct === true,
          correctAnswer: OPTION_KEYS.includes(item?.correctAnswer) ? item.correctAnswer : ""
        })) : []
      };
    });
    return send(res, 200, {
      ok: true,
      submissions,
      nextCursor: snapshot.size === limit ? snapshot.docs[snapshot.docs.length - 1].id : null
    });
  } catch (error) {
    console.error("teacherSubmissions failed", error);
    return send(res, 500, { error: "Could not list submissions" });
  }
});

// Student-facing list APIs expose only assigned quiz metadata and the signed-in student's own results.
export const teacherMaterials = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  const actor = await requireActor(req, ["teacher"], "teacherMaterials");
  if (actor.error) return send(res, actor.status, { error: actor.error });

  if (req.method === "GET") {
    const classId = String(req.query.classId ?? "").trim();
    if (classId && !/^[a-zA-Z0-9_-]{1,100}$/.test(classId)) return send(res, 400, { error: "Invalid class id" });
    try {
      if (classId) {
        const classSnap = await db.collection("categories").doc(classId).get();
        if (!classSnap.exists || classSnap.data()?.ownerUid !== actor.uid) {
          return send(res, 404, { error: "Class not found" });
        }
      }
      let query = db.collection("class_materials").where("teacherUid", "==", actor.uid);
      if (classId) query = query.where("classId", "==", classId);
      const snapshot = await query.orderBy("uploadedAt", "desc").limit(100).get();
      const materialDocs = snapshot.docs;
      // Also verify class ownership for unfiltered legacy records. A stale or
      // malformed teacherUid must not expose materials from another teacher's class.
      const classIds = [...new Set(materialDocs.map(doc => String(doc.data().classId || "")).filter(Boolean))];
      const classRefs = classIds.map(id => db.collection("categories").doc(id));
      const classSnaps = classRefs.length ? await db.getAll(...classRefs) : [];
      const ownedClassIds = new Set(
        classSnaps.filter(snap => snap.exists && snap.data()?.ownerUid === actor.uid).map(snap => snap.id)
      );
      return send(res, 200, {
        ok: true,
        materials: materialDocs
          .filter(doc => ownedClassIds.has(String(doc.data().classId || "")))
          .map(doc => {
            const data = doc.data();
            return {
              id: doc.id, classId: data.classId, title: data.title,
              description: data.description || "", dueDate: data.dueDate || "",
              uploadedBy: data.uploadedBy || "", uploadedAt: data.uploadedAt?.toDate?.().toISOString?.() || null
            };
          })
      });
    } catch (error) {
      console.error("teacherMaterials list failed", error);
      return send(res, 500, { error: "Could not load class materials" });
    }
  }

  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;
  const action = String(input.action ?? "");
  const materialId = String(input.id ?? "").trim();

  if (action === "delete") {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(materialId)) return send(res, 400, { error: "Invalid material id" });
    try {
      const ref = db.collection("class_materials").doc(materialId);
      await db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (!snap.exists || snap.data()?.teacherUid !== actor.uid) throw new Error("MATERIAL_NOT_OWNED");
        tx.delete(ref);
      });
      return send(res, 200, { ok: true, id: materialId });
    } catch (error) {
      if (error.message === "MATERIAL_NOT_OWNED") return send(res, 404, { error: "Material not found" });
      console.error("teacherMaterials delete failed", error);
      return send(res, 500, { error: "Could not delete class material" });
    }
  }

  if (action !== "create") return send(res, 400, { error: "Unknown material action" });
  const classId = String(input.classId ?? "").trim();
  const title = String(input.title ?? "").trim();
  const description = String(input.description ?? "").trim();
  const dueDate = String(input.dueDate ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(classId)) return send(res, 400, { error: "Invalid class id" });
  if (!title || title.length > 120) return send(res, 400, { error: "Title must be 1–120 characters" });
  if (description.length > 5000) return send(res, 400, { error: "Description is too long" });
  if (dueDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return send(res, 400, { error: "Invalid due date" });
    const parsedDueDate = new Date(`${dueDate}T00:00:00.000Z`);
    if (Number.isNaN(parsedDueDate.getTime()) || parsedDueDate.toISOString().slice(0, 10) !== dueDate) {
      return send(res, 400, { error: "Invalid due date" });
    }
  }

  const classRef = db.collection("categories").doc(classId);
  const materialRef = db.collection("class_materials").doc();
  try {
    await db.runTransaction(async tx => {
      const classSnap = await tx.get(classRef);
      if (!classSnap.exists || classSnap.data()?.ownerUid !== actor.uid) throw new Error("CLASS_NOT_OWNED");
      tx.update(classRef, { materialProvisioningVersion: FieldValue.increment(1) });
      tx.create(materialRef, {
        classId, teacherUid: actor.uid, title, description, dueDate,
        uploadedBy: actor.profile.username || actor.profile.name || "",
        uploadedAt: FieldValue.serverTimestamp()
      });
    });
    return send(res, 201, {
      ok: true,
      material: {
        id: materialRef.id, classId, title, description, dueDate,
        uploadedBy: actor.profile.username || actor.profile.name || "",
        uploadedAt: new Date().toISOString()
      }
    });
  } catch (error) {
    if (error.message === "CLASS_NOT_OWNED") return send(res, 404, { error: "Class not found" });
    console.error("teacherMaterials create failed", error);
    return send(res, 500, { error: "Could not create class material" });
  }
});

export const studentMaterials = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
  const actor = await requireActor(req, ["student"], "studentMaterials");
  if (actor.error) return send(res, actor.status, { error: actor.error });
  const classId = String(actor.profile.classId ?? "").trim();
  const teacherUid = String(actor.profile.teacherUid ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(classId) || !teacherUid) return send(res, 200, { ok: true, materials: [] });
  try {
    const classSnap = await db.collection("categories").doc(classId).get();
    if (!classSnap.exists || classSnap.data()?.ownerUid !== teacherUid) {
      return send(res, 200, { ok: true, materials: [] });
    }
    const snapshot = await db.collection("class_materials")
      .where("classId", "==", classId)
      .where("teacherUid", "==", teacherUid)
      .orderBy("uploadedAt", "desc")
      .limit(100)
      .get();
    return send(res, 200, {
      ok: true,
      materials: snapshot.docs.map(doc => {
        const data = doc.data();
        return {
          id: doc.id, classId, title: data.title,
          description: data.description || "", dueDate: data.dueDate || "",
          uploadedBy: data.uploadedBy || "", uploadedAt: data.uploadedAt?.toDate?.().toISOString?.() || null
        };
      })
    });
  } catch (error) {
    console.error("studentMaterials failed", error);
    return send(res, 500, { error: "Could not load class materials" });
  }
});

export const studentClass = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
  const actor = await requireActor(req, ["student"], "studentClass");
  if (actor.error) return send(res, actor.status, { error: actor.error });
  const classId = String(actor.profile.classId ?? "").trim();
  const teacherUid = String(actor.profile.teacherUid ?? "").trim();
  if (!classId || !teacherUid) return send(res, 200, { ok: true, class: null });
  try {
    const snap = await db.collection("categories").doc(classId).get();
    if (!snap.exists || snap.data()?.ownerUid !== teacherUid) {
      return send(res, 200, { ok: true, class: null });
    }
    const data = snap.data();
    return send(res, 200, {
      ok: true,
      class: { id: snap.id, name: data.name || "", icon: data.icon || "fa-folder", ownerUid: data.ownerUid }
    });
  } catch (error) {
    console.error("studentClass failed", error);
    return send(res, 500, { error: "Could not load assigned class" });
  }
});

export const studentQuizzes = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
  const actor = await requireActor(req, ["student"], "studentQuizzes");
  if (actor.error) return send(res, actor.status, { error: actor.error });
  const classId = actor.profile.classId;
  const teacherUid = actor.profile.teacherUid;
  if (!classId || !teacherUid) return send(res, 200, { ok: true, quizzes: [], nextCursor: null });
  const assignedClass = await db.collection("categories").doc(String(classId)).get();
  if (!assignedClass.exists || assignedClass.data()?.ownerUid !== teacherUid) {
    return send(res, 200, { ok: true, quizzes: [], nextCursor: null });
  }
  const rawLimit = req.query.limit == null ? "50" : String(req.query.limit);
  if (!/^\d{1,3}$/.test(rawLimit)) return send(res, 400, { error: "Invalid limit" });
  const limit = Number(rawLimit);
  if (limit < 1 || limit > 100) return send(res, 400, { error: "Limit must be between 1 and 100" });
  const cursor = req.query.cursor == null ? null : String(req.query.cursor).trim();
  if (cursor !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(cursor)) return send(res, 400, { error: "Invalid cursor" });
  try {
    let query = db.collection("quizzes")
      .where("teacherUid", "==", teacherUid)
      .where("categoryId", "==", classId)
      .where("published", "==", true)
      .orderBy("updatedAt", "desc")
      .orderBy(FieldPath.documentId(), "desc")
      .limit(limit);
    if (cursor) {
      const cursorSnap = await db.collection("quizzes").doc(cursor).get();
      const row = cursorSnap.exists ? cursorSnap.data() : null;
      if (!row || row.teacherUid !== teacherUid || row.categoryId !== classId || row.published !== true) {
        return send(res, 400, { error: "Invalid cursor" });
      }
      query = query.startAfter(cursorSnap);
    }
    const snapshot = await query.get();
    const quizzes = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        title: data.title || "",
        subject: data.subject || "",
        duration: data.duration || null,
        questionCount: data.questionCount || 0,
        updatedAt: data.updatedAt?.toDate?.().toISOString?.() || null
      };
    });
    return send(res, 200, {
      ok: true,
      quizzes,
      nextCursor: snapshot.size === limit ? snapshot.docs[snapshot.docs.length - 1].id : null
    });
  } catch (error) {
    console.error("studentQuizzes failed", error);
    return send(res, 500, { error: "Could not list assigned quizzes" });
  }
});

export const studentSubmissions = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "GET") return send(res, 405, { error: "Method not allowed" });
  const actor = await requireActor(req, ["student"], "studentSubmissions");
  if (actor.error) return send(res, actor.status, { error: actor.error });
  const rawLimit = req.query.limit == null ? "50" : String(req.query.limit);
  if (!/^\d{1,3}$/.test(rawLimit)) return send(res, 400, { error: "Invalid limit" });
  const limit = Number(rawLimit);
  if (limit < 1 || limit > 100) return send(res, 400, { error: "Limit must be between 1 and 100" });
  const cursor = req.query.cursor == null ? null : String(req.query.cursor).trim();
  if (cursor !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(cursor)) return send(res, 400, { error: "Invalid cursor" });
  try {
    let query = db.collection("submissions")
      .where("studentUid", "==", actor.uid)
      .orderBy("submittedAt", "desc")
      .orderBy(FieldPath.documentId(), "desc")
      .limit(limit);
    if (cursor) {
      const cursorSnap = await db.collection("submissions").doc(cursor).get();
      if (!cursorSnap.exists || cursorSnap.data()?.studentUid !== actor.uid) {
        return send(res, 400, { error: "Invalid cursor" });
      }
      query = query.startAfter(cursorSnap);
    }
    const snapshot = await query.get();
    const rawSubmissionDocs = snapshot.docs;
    const quizIds = [...new Set(rawSubmissionDocs.map(doc => String(doc.data().quizId || "")).filter(Boolean))];
    const quizRefs = quizIds.map(id => db.collection("quizzes").doc(id));
    const quizSnaps = quizRefs.length ? await db.getAll(...quizRefs) : [];
    const quizById = new Map(quizSnaps.map(snap => [snap.id, snap]));
    const classId = String(actor.profile.classId || "");
    const teacherUid = String(actor.profile.teacherUid || "");
    const classSnap = classId ? await db.collection("categories").doc(classId).get() : null;
    const classIsOwned = Boolean(classSnap?.exists && classSnap.data()?.ownerUid === teacherUid);
    const submissions = rawSubmissionDocs.filter(doc => {
      const data = doc.data();
      const quiz = quizById.get(String(data.quizId || ""));
      return classIsOwned && quiz?.exists &&
        quiz.data()?.teacherUid === teacherUid &&
        quiz.data()?.categoryId === classId &&
        data.categoryId === classId &&
        data.teacherUid === teacherUid;
    }).map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        quizId: data.quizId || null,
        quizTitle: data.quizTitle || "",
        username: data.username || "",
        score: typeof data.score === "number" ? data.score : null,
        correctCount: Number(data.correctCount || 0),
        wrongCount: Number(data.wrongCount || 0),
        totalQuestions: Number(data.totalQuestions || 0),
        timeTakenSec: Number(data.timeTakenSec || 0),
        gradingVersion: Number.isInteger(data.gradingVersion) ? data.gradingVersion : 0,
        verifiedByServer: isServerVerifiedSubmission(data),
        submittedAt: data.submittedAt?.toDate?.().toISOString?.() || (typeof data.submittedAt === "string" ? data.submittedAt : null),
        userAnswers: data.userAnswers && typeof data.userAnswers === "object" ? Object.fromEntries(
          Object.entries(data.userAnswers).slice(0, 100).map(([id, selected]) => [id, OPTION_KEYS.includes(selected) ? selected : ""])
        ) : {},
        review: Array.isArray(data.review) ? data.review.slice(0, 100).map((item) => ({
          questionId: typeof item?.questionId === "string" ? item.questionId : "",
          selected: OPTION_KEYS.includes(item?.selected) ? item.selected : "",
          correct: item?.correct === true,
          correctAnswer: OPTION_KEYS.includes(item?.correctAnswer) ? item.correctAnswer : ""
        })) : [],
        questionsSnapshot: Array.isArray(data.questionsSnapshot) ? data.questionsSnapshot.slice(0, 100).map((q) => ({
          id: typeof q?.id === "string" ? q.id : "",
          text: typeof q?.text === "string" ? q.text.slice(0, 5000) : "",
          options: q?.options && typeof q.options === "object" ? Object.fromEntries(
            OPTION_KEYS.map((key) => [key, typeof q.options[key] === "string" ? q.options[key].slice(0, 2000) : ""])
          ) : {}
        })) : []
      };
    });
    return send(res, 200, {
      ok: true,
      submissions,
      nextCursor: snapshot.size === limit ? snapshot.docs[snapshot.docs.length - 1].id : null
    });
  } catch (error) {
    console.error("studentSubmissions failed", error);
    return send(res, 500, { error: "Could not list student results" });
  }
});
