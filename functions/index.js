import { randomUUID } from "node:crypto";
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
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
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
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
  const now = Timestamp.now();
  const staleBefore = Timestamp.fromMillis(now.toMillis() - 10 * 60 * 1000);
  let reserved = false;
  let uid = null;

  try {
    await db.runTransaction(async (tx) => {
      const existing = await tx.get(usernameRef);
      if (existing.exists) {
        const data = existing.data();
        const staleCreating = data.status === "creating" &&
          data.createdAt instanceof Timestamp &&
          data.createdAt.toMillis() < staleBefore.toMillis();
        if (!staleCreating) throw new Error("USERNAME_TAKEN");
      }
      tx.set(usernameRef, {
        status: "creating",
        requestId,
        createdAt: now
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
