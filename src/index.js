// Public entry point for simple-opentelemetry-attribute-sanitizer.
//
// Re-exporting everything from one module keeps the import surface stable even
// if the internal file layout changes later.

export {
  ATTR_TYPES,
  AttributeError,
  coerceValue,
  coerceToType,
  typeOf,
  sanitizeAttributes,
} from "./core.js";
