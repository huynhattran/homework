import { randomUUID } from "node:crypto";
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { onRequest } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";

if (!getApps().length) initializeApp();

const REGION = process.env.FUNCTIONS_REGION || "us-central1";
const ALLOWED_ORIGINS = [
  "https://huynhattran.github.io",
  "http://localhost:5000",
  "http://127.0.0.1:5000"
];
const USERNAME_PATTERN = /^[a-z0-9._-]{3,30}$/;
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
  res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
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

async function requireActor(req, allowedRoles) {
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
    return { uid: decoded.uid, profile };
  } catch {
    return { error: "Invalid or expired token", status: 401 };
  }
}

function normalizeUsername(value) {
  return String(value ?? "").trim().toLowerCase();
}

export function validateManagedUser(input) {
  const username = normalizeUsername(input.username);
  const name = String(input.name ?? input.fullName ?? "").trim();
  const password = String(input.password ?? "");
  const role = String(input.role ?? "");
  const classId = input.classId ? String(input.classId).trim() : null;

  if (!USERNAME_PATTERN.test(username)) return { error: "Invalid username" };
  if (!name || name.length > 80) return { error: "Invalid name" };
  if (password.length < 8 || password.length > 128) return { error: "Password must be 8–128 characters" };
  if (!["teacher", "student"].includes(role)) return { error: "Invalid role" };
  if (role === "student" && !classId) return { error: "Student must have a classId" };
  if (role === "teacher" && classId) return { error: "Teacher account cannot be assigned to a student class" };

  return { username, name, password, role, classId };
}

export const usernameToEmail = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;
  const username = normalizeUsername(input.username);
  if (!USERNAME_PATTERN.test(username)) return send(res, 400, { error: "Invalid username" });

  // This is a deterministic mapping only; it does not reveal whether an account exists.
  return send(res, 200, { email: username + INTERNAL_EMAIL_DOMAIN });
});

export const createManagedUser = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;

  const actor = await requireActor(req, ["admin", "teacher"]);
  if (actor.error) return send(res, actor.status, { error: actor.error });

  const validated = validateManagedUser(input);
  if (validated.error) return send(res, 400, { error: validated.error });

  const { username, name, password, role, classId } = validated;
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
      email: username + INTERNAL_EMAIL_DOMAIN,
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
      tx.create(db.collection("users").doc(uid), profile);
      tx.update(usernameRef, {
        uid,
        status: "active",
        createdAt: FieldValue.serverTimestamp()
      });
    });

    return send(res, 201, {
      ok: true,
      user: { uid, username, name, role, classId, teacherUid, mustChangePassword: true }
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
  const actor = await requireActor(req, ["teacher"]);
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
  const validated = validateClassInput(input);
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
        const students = await tx.get(db.collection("users").where("classId", "==", ref.id).limit(1));
        const quizzes = await tx.get(db.collection("quizzes").where("categoryId", "==", ref.id).limit(1));
        if (!students.empty || !quizzes.empty) throw new Error("CLASS_NOT_EMPTY");
        tx.delete(ref);
      });
      return send(res, 200, { ok: true, deletedId: ref.id });
    }
    return send(res, 400, { error: "Unknown class action" });
  } catch (error) {
    if (error.message === "CLASS_NOT_OWNED") return send(res, 404, { error: "Class not found" });
    if (error.message === "CLASS_NOT_EMPTY") return send(res, 409, { error: "Class still has students or quizzes" });
    console.error("teacherClasses mutation failed", error);
    return send(res, 500, { error: "Could not update class" });
  }
}

export const teacherClasses = onRequest(handleTeacherClasses);

export const moveStudentToClass = onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed" });
  const input = parseJson(req, res);
  if (!input) return;
  const actor = await requireActor(req, ["teacher"]);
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

  const actor = await requireActor(req, ["teacher"]);
  if (actor.error) return send(res, actor.status, { error: actor.error });

  const rawLimit = req.query.limit == null ? "50" : String(req.query.limit);
  if (!/^\\d{1,3}$/.test(rawLimit)) return send(res, 400, { error: "Invalid limit" });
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

  try {
    // Query by teacher ownership, then apply role/status/creator checks before returning data.
    const snapshot = await db.collection("users")
      .where("teacherUid", "==", actor.uid)
      .limit(200)
      .get();
    const students = snapshot.docs
      .map((doc) => ({ uid: doc.id, ...doc.data() }))
      .filter((student) =>
        student.role === "student" &&
        student.status === "active" &&
        student.createdBy === actor.uid &&
        (!classId || student.classId === classId)
      )
      .slice(0, limit)
      .map((student) => ({
        uid: student.uid,
        username: student.username || "",
        name: student.name || student.fullName || "",
        classId: student.classId || null,
        mustChangePassword: student.mustChangePassword === true
      }));

    return send(res, 200, {
      ok: true,
      students,
      limit,
      scanned: snapshot.size,
      scanCap: 200
    });
  } catch (error) {
    console.error("teacherStudents failed", error);
    return send(res, 500, { error: "Could not list students" });
  }
});
