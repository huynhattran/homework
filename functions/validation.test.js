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

test("rejects invalid usernames and roles", () => {
  assert.equal(validateManagedUser({
    username: "bad name",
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
