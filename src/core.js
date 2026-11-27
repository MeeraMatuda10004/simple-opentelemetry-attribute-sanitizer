// Core validation and coercion for OpenTelemetry attribute values.
//
// OpenTelemetry attributes are a flat map of string keys to primitive values.
// The spec permits: string, boolean, integer (int64), double, and arrays of
// those. Anything else must be rejected or coerced before it reaches an
// exporter, because exporters serialize these values directly and a stray
// object or BigInt will either throw or silently corrupt the payload.
//
// Design decision: this library is strict about *types* but lenient about
// *representations*. A numeric string like "42" is coerced to the integer 42,
// because instrumentation frequently reads values from environment variables
// and HTTP headers where everything is a string. But an object or a function
// is always rejected, because there is no unambiguous primitive to coerce it
// to and guessing would hide a bug in the caller.

/** The set of primitive kinds OpenTelemetry allows as attribute values. */
export const ATTR_TYPES = Object.freeze({
  STRING: "string",
  BOOL: "boolean",
  INT: "int",
  DOUBLE: "double",
});

// Values outside this range cannot be represented as an int64. JavaScript
// numbers are IEEE-754 doubles, so we bound integers to the safe integer range
// rather than pretending to support the full int64 domain.
const INT_MIN = Number.MIN_SAFE_INTEGER;
const INT_MAX = Number.MAX_SAFE_INTEGER;

/**
 * Error thrown when an attribute cannot be coerced to any allowed type.
 *
 * We use a dedicated subclass rather than a plain Error so callers can catch
 * sanitizer failures specifically without swallowing unrelated errors.
 */
export class AttributeError extends Error {
  /**
   * @param {string} key Attribute key that failed.
   * @param {string} reason Human-readable explanation.
   */
  constructor(key, reason) {
    super(`attribute "${key}": ${reason}`);
    this.name = "AttributeError";
    this.key = key;
    this.reason = reason;
  }
}

/**
 * Coerce a single raw value to a primitive OpenTelemetry attribute value.
 *
 * @param {string} key Attribute key, used only for error messages.
 * @param {unknown} value Raw value from instrumentation.
 * @returns {string|boolean|number} Coerced primitive.
 * @throws {AttributeError} When the value cannot be coerced.
 */
export function coerceValue(key, value) {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      // NaN and Infinity have no JSON representation and no OpenTelemetry
      // double encoding, so they must not pass through.
      throw new AttributeError(key, "number must be finite");
    }
    return value;
  }
  if (typeof value === "bigint") {
    // BigInt is a real integer but not expressible as a JS number safely.
    // Reject rather than silently lose precision.
    throw new AttributeError(key, "bigint is not supported; use a number");
  }
  if (typeof value === "undefined") {
    throw new AttributeError(key, "undefined is not a valid attribute value");
  }
  if (value === null) {
    throw new AttributeError(key, "null is not a valid attribute value");
  }
  if (typeof value === "object") {
    throw new AttributeError(key, "object is not a valid attribute value");
  }
  throw new AttributeError(key, `unsupported value type ${typeof value}`);
}

/**
 * Coerce a raw value toward a specific declared OpenTelemetry type.
 *
 * @param {string} key Attribute key.
 * @param {unknown} value Raw value.
 * @param {string} type One of the values of {@link ATTR_TYPES}.
 * @returns {string|boolean|number} Coerced value matching `type`.
 * @throws {AttributeError} When coercion is impossible or lossy.
 */
export function coerceToType(key, value, type) {
  switch (type) {
    case ATTR_TYPES.STRING:
      return coerceToString(key, value);
    case ATTR_TYPES.BOOL:
      return coerceToBool(key, value);
    case ATTR_TYPES.INT:
      return coerceToInt(key, value);
    case ATTR_TYPES.DOUBLE:
      return coerceToDouble(key, value);
    default:
      throw new AttributeError(key, `unknown attribute type "${type}"`);
  }
}

/**
 * Coerce to a string. Numbers and booleans are stringified because their
 * textual form is unambiguous; objects are not.
 */
function coerceToString(key, value) {
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new AttributeError(key, "cannot stringify non-finite number");
    }
    return String(value);
  }
  throw new AttributeError(key, `cannot coerce ${describe(value)} to string`);
}

/**
 * Coerce to a boolean. Accepts the usual textual spellings plus 0/1.
 * We deliberately do NOT treat the string "" or "false"-like garbage as
 * false, because silently mapping typos to false hides configuration bugs.
 */
function coerceToBool(key, value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (value === 1) return true;
    if (value === 0) return false;
    throw new AttributeError(key, `cannot coerce number ${value} to boolean`);
  }
  if (typeof value === "string") {
    const lowered = value.trim().toLowerCase();
    if (lowered === "true" || lowered === "1") return true;
    if (lowered === "false" || lowered === "0") return false;
    throw new AttributeError(key, `cannot coerce string "${value}" to boolean`);
  }
  throw new AttributeError(key, `cannot coerce ${describe(value)} to boolean`);
}

/**
 * Coerce to an integer. Accepts integral numbers and strings that parse as
 * integers. A string like "3.0" is rejected even though it is numerically
 * integral, because the caller almost certainly meant a double.
 */
function coerceToInt(key, value) {
  let n;
  if (typeof value === "number") {
    n = value;
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^[+-]?\d+$/.test(trimmed)) {
      throw new AttributeError(key, `cannot coerce string "${value}" to int`);
    }
    n = Number(trimmed);
  } else {
    throw new AttributeError(key, `cannot coerce ${describe(value)} to int`);
  }
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    throw new AttributeError(key, `value ${value} is not an integer`);
  }
  if (n < INT_MIN || n > INT_MAX) {
    throw new AttributeError(key, `integer ${n} is outside the safe range`);
  }
  return n;
}

/**
 * Coerce to a double. Any finite number or numeric string is accepted; the
 * check is only that the result is finite.
 */
function coerceToDouble(key, value) {
  let n;
  if (typeof value === "number") {
    n = value;
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") {
      throw new AttributeError(key, "empty string is not a number");
    }
    n = Number(trimmed);
  } else {
    throw new AttributeError(key, `cannot coerce ${describe(value)} to double`);
  }
  if (!Number.isFinite(n)) {
    throw new AttributeError(key, `value ${value} is not a finite double`);
  }
  return n;
}

/**
 * Produce a short human-readable description of a value for error messages.
 *
 * @param {unknown} value Any value.
 * @returns {string} Description.
 */
function describe(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

/**
 * Determine the OpenTelemetry type of a value produced by {@link coerceValue}.
 *
 * @param {string|boolean|number} value A coerced primitive.
 * @returns {string} One of {@link ATTR_TYPES}.
 */
export function typeOf(value) {
  if (typeof value === "string") return ATTR_TYPES.STRING;
  if (typeof value === "boolean") return ATTR_TYPES.BOOL;
  if (typeof value === "number") {
    return Number.isInteger(value) ? ATTR_TYPES.INT : ATTR_TYPES.DOUBLE;
  }
  throw new AttributeError("<value>", `not a coerced primitive: ${describe(value)}`);
}

/**
 * Sanitize a whole attribute map.
 *
 * The `schema` argument is an optional map from attribute key to a required
 * type. Keys present in `schema` are coerced to that type and their absence is
 * an error only if `options.requireAll` is true. Keys not in `schema` are
 * coerced by their natural type and kept.
 *
 * @param {Record<string, unknown>} attrs Raw attribute map.
 * @param {object} [options]
 * @param {Record<string, string>} [options.schema] Required type per key.
 * @param {boolean} [options.requireAll=false] Reject missing schema keys.
 * @param {boolean} [options.dropInvalid=false] Skip bad keys instead of throwing.
 * @returns {Record<string, string|boolean|number>} Sanitized map.
 * @throws {AttributeError} When a value fails and `dropInvalid` is false.
 */
export function sanitizeAttributes(attrs, options = {}) {
  if (attrs === null || typeof attrs !== "object" || Array.isArray(attrs)) {
    throw new AttributeError("<attributes>", "expected a plain object");
  }
  const schema = options.schema ?? {};
  const requireAll = options.requireAll === true;
  const dropInvalid = options.dropInvalid === true;

  const out = {};
  for (const [key, value] of Object.entries(attrs)) {
    const declared = schema[key];
    try {
      out[key] = declared
        ? coerceToType(key, value, declared)
        : coerceValue(key, value);
    } catch (err) {
      if (err instanceof AttributeError && dropInvalid) {
        continue;
      }
      throw err;
    }
  }

  if (requireAll) {
    for (const key of Object.keys(schema)) {
      if (!(key in out)) {
        // Only a missing key is an error here. A present-but-invalid key was
        // already handled above and may have been dropped.
        if (!(key in attrs)) {
          throw new AttributeError(key, "required attribute is missing");
        }
      }
    }
  }

  return out;
}
