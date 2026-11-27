# simple-opentelemetry-attribute-sanitizer

Validates and coerces key-value attribute pairs against OpenTelemetry semantic type constraints, with zero dependencies.

## Usage

```js
import {
  ATTR_TYPES,
  AttributeError,
  sanitizeAttributes,
} from "simple-opentelemetry-attribute-sanitizer";

const attrs = sanitizeAttributes(
  { "http.status_code": "200", "http.retry": "true", "http.ratio": 0.75 },
  {
    schema: {
      "http.status_code": ATTR_TYPES.INT,
      "http.retry": ATTR_TYPES.BOOL,
      "http.ratio": ATTR_TYPES.DOUBLE,
    },
    requireAll: true,
  },
);
// => { "http.status_code": 200, "http.retry": true, "http.ratio": 0.75 }

try {
  sanitizeAttributes({ payload: {} });
} catch (err) {
  if (err instanceof AttributeError) {
    console.error(err.key, err.reason);
  }
}
```

The module also exports the lower-level pieces used above: `coerceValue(key, value)`, `coerceToType(key, value, type)`, and `typeOf(value)`.

## Why this exists

OpenTelemetry attributes are a flat map of string keys to primitives: string, boolean, integer, and double. Instrumentation often reads those values from sources that only produce strings (environment variables, HTTP headers, CLI flags), so by the time they reach an exporter they are the wrong type. Exporters then either throw or, worse, serialize a value that downstream tooling cannot interpret.

The trade-off: this library is strict about *types* and lenient about *representations*. A numeric string like `"42"` is coerced to the integer `42`, because that is what the instrumentation author almost certainly meant. But an object, array, `null`, `undefined`, or `bigint` is always rejected, because there is no unambiguous primitive to coerce it to and guessing would hide a real bug. Similarly, `"3.0"` is rejected when an integer is required even though it is numerically integral, and `"yes"` is rejected as a boolean.

## The awkward edge

Integers are bounded to `Number.MIN_SAFE_INTEGER` .. `Number.MAX_SAFE_INTEGER`, not the full int64 range. JavaScript numbers are IEEE-754 doubles, so a value outside that window cannot round-trip without silent precision loss. Passing one raises `AttributeError` instead of corrupting the attribute. If you genuinely need full int64 values, encode them as strings and declare the attribute as `ATTR_TYPES.STRING`.

By default `sanitizeAttributes` throws on the first invalid value. Pass `{ dropInvalid: true }` to skip invalid keys instead, and `{ requireAll: true }` to additionally reject any key declared in `schema` that is missing from the input.
