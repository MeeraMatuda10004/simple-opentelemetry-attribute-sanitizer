import test from "node:test";
import assert from "node:assert/strict";

import {
  ATTR_TYPES,
  AttributeError,
  coerceValue,
  coerceToType,
  typeOf,
  sanitizeAttributes,
} from "../src/index.js";

test("coerceValue passes through strings, booleans and finite numbers", () => {
  assert.equal(coerceValue("k", "hello"), "hello");
  assert.equal(coerceValue("k", true), true);
  assert.equal(coerceValue("k", 42), 42);
  assert.equal(coerceValue("k", 3.5), 3.5);
});

test("coerceValue rejects non-finite numbers", () => {
  assert.throws(() => coerceValue("k", NaN), AttributeError);
  assert.throws(() => coerceValue("k", Infinity), AttributeError);
  assert.throws(() => coerceValue("k", -Infinity), AttributeError);
});

test("coerceValue rejects null, undefined, objects and bigints", () => {
  assert.throws(() => coerceValue("k", null), AttributeError);
  assert.throws(() => coerceValue("k", undefined), AttributeError);
  assert.throws(() => coerceValue("k", {}), AttributeError);
  assert.throws(() => coerceValue("k", []), AttributeError);
  assert.throws(() => coerceValue("k", 1n), AttributeError);
});

test("coerceToType coerces numeric strings to int", () => {
  assert.equal(coerceToType("k", "42", ATTR_TYPES.INT), 42);
  assert.equal(coerceToType("k", "-7", ATTR_TYPES.INT), -7);
  assert.equal(coerceToType("k", "+3", ATTR_TYPES.INT), 3);
});

test("coerceToType rejects non-integer strings for int", () => {
  assert.throws(() => coerceToType("k", "3.0", ATTR_TYPES.INT), AttributeError);
  assert.throws(() => coerceToType("k", "abc", ATTR_TYPES.INT), AttributeError);
  assert.throws(() => coerceToType("k", "", ATTR_TYPES.INT), AttributeError);
});

test("coerceToType rejects numbers outside the safe integer range", () => {
  assert.throws(
    () => coerceToType("k", Number.MAX_SAFE_INTEGER + 2, ATTR_TYPES.INT),
    AttributeError,
  );
  assert.equal(
    coerceToType("k", Number.MAX_SAFE_INTEGER, ATTR_TYPES.INT),
    Number.MAX_SAFE_INTEGER,
  );
});

test("coerceToType coerces booleans from strings and 0/1", () => {
  assert.equal(coerceToType("k", "TRUE", ATTR_TYPES.BOOL), true);
  assert.equal(coerceToType("k", " false ", ATTR_TYPES.BOOL), false);
  assert.equal(coerceToType("k", "1", ATTR_TYPES.BOOL), true);
  assert.equal(coerceToType("k", 0, ATTR_TYPES.BOOL), false);
});

test("coerceToType rejects ambiguous boolean strings", () => {
  assert.throws(() => coerceToType("k", "yes", ATTR_TYPES.BOOL), AttributeError);
  assert.throws(() => coerceToType("k", "", ATTR_TYPES.BOOL), AttributeError);
  assert.throws(() => coerceToType("k", 2, ATTR_TYPES.BOOL), AttributeError);
});

test("coerceToType stringifies numbers and booleans", () => {
  assert.equal(coerceToType("k", 5, ATTR_TYPES.STRING), "5");
  assert.equal(coerceToType("k", false, ATTR_TYPES.STRING), "false");
});

test("coerceToType parses doubles from strings", () => {
  assert.equal(coerceToType("k", "3.14", ATTR_TYPES.DOUBLE), 3.14);
  assert.equal(coerceToType("k", "1e3", ATTR_TYPES.DOUBLE), 1000);
  assert.throws(() => coerceToType("k", "", ATTR_TYPES.DOUBLE), AttributeError);
  assert.throws(() => coerceToType("k", "nope", ATTR_TYPES.DOUBLE), AttributeError);
});

test("coerceToType rejects unknown type names", () => {
  assert.throws(() => coerceToType("k", "x", "float"), AttributeError);
});

test("typeOf classifies coerced primitives", () => {
  assert.equal(typeOf("x"), ATTR_TYPES.STRING);
  assert.equal(typeOf(true), ATTR_TYPES.BOOL);
  assert.equal(typeOf(7), ATTR_TYPES.INT);
  assert.equal(typeOf(7.5), ATTR_TYPES.DOUBLE);
  assert.throws(() => typeOf({}), AttributeError);
});

test("sanitizeAttributes coerces by natural type", () => {
  const out = sanitizeAttributes({ a: "x", b: 1, c: 2.5, d: false });
  assert.deepEqual(out, { a: "x", b: 1, c: 2.5, d: false });
});

test("sanitizeAttributes applies the schema", () => {
  const out = sanitizeAttributes(
    { count: "10", ratio: "0.5", flag: "true" },
    { schema: { count: ATTR_TYPES.INT, ratio: ATTR_TYPES.DOUBLE, flag: ATTR_TYPES.BOOL } },
  );
  assert.deepEqual(out, { count: 10, ratio: 0.5, flag: true });
});

test("sanitizeAttributes throws on invalid values by default", () => {
  assert.throws(
    () => sanitizeAttributes({ a: {} }),
    AttributeError,
  );
});

test("sanitizeAttributes drops invalid values when asked", () => {
  const out = sanitizeAttributes(
    { good: 1, bad: {} },
    { dropInvalid: true },
  );
  assert.deepEqual(out, { good: 1 });
});

test("sanitizeAttributes enforces requireAll", () => {
  assert.throws(
    () => sanitizeAttributes({}, { schema: { a: ATTR_TYPES.STRING }, requireAll: true }),
    AttributeError,
  );
  const out = sanitizeAttributes(
    { a: "present" },
    { schema: { a: ATTR_TYPES.STRING }, requireAll: true },
  );
  assert.deepEqual(out, { a: "present" });
});

test("sanitizeAttributes rejects non-object input", () => {
  assert.throws(() => sanitizeAttributes(null), AttributeError);
  assert.throws(() => sanitizeAttributes([]), AttributeError);
  assert.throws(() => sanitizeAttributes("nope"), AttributeError);
});

test("AttributeError carries the offending key and reason", () => {
  try {
    coerceValue("http.status", {});
    assert.fail("expected throw");
  } catch (err) {
    assert.ok(err instanceof AttributeError);
    assert.equal(err.key, "http.status");
    assert.match(err.message, /http\.status/);
  }
});
