// Just enough TOML reading to tell whether Cargo.toml changed outside its [dependencies] table.

const OPAQUE = [
  /#[^\n]*/y, // comment
  /"""(?:\\[\s\S]|[^\\])*?"""(?!")/y, // multi-line basic string
  /'''[\s\S]*?'''(?!')/y, // multi-line literal string
  /"(?:\\.|[^"\\\n])*"/y, // basic string
  /'[^'\n]*'/y, // literal string
];

const DEPENDENCIES = /^\[\s*(?:dependencies|"dependencies"|'dependencies')\s*(?:\]|\.)/;

/** A comment or a whole string, or else the next character. */
function tokenAt(source: string, index: number): string {
  for (const pattern of OPAQUE) {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    if (match) return match[0];
  }
  return source.charAt(index);
}

function depthChange(token: string): number {
  if (token === "[" || token === "{") return 1;
  return token === "]" || token === "}" ? -1 : 0;
}

/** Table headers and `key = value` statements, without comments and blank lines. */
export function tomlStatements(source: string): string[] {
  const statements: string[] = [];
  let current = "";
  let depth = 0;
  let index = 0;
  while (index < source.length) {
    const token = tokenAt(source, index);
    index += token.length;
    if (token === "\n" && depth === 0) {
      statements.push(current.trim());
      current = "";
    } else if (!token.startsWith("#")) {
      depth += depthChange(token);
      current += token;
    }
  }
  statements.push(current.trim());
  return statements.filter((statement) => statement !== "");
}

/** Keys that make cargo take a crate from somewhere else, whose `build.rs` then runs during verify. */
const SOURCE_KEYS = new Set(["path", "git", "registry", "registry-index"]);

/** `text` cut at every `separator` that is outside strings, brackets and braces. */
function splitTopLevel(text: string, separator: string): string[] {
  const parts = [""];
  let depth = 0;
  let index = 0;
  while (index < text.length) {
    const token = tokenAt(text, index);
    index += token.length;
    depth += depthChange(token);
    if (token === separator && depth === 0) parts.push("");
    else if (!token.startsWith("#")) parts[parts.length - 1] += token;
  }
  return parts.map((part) => part.trim());
}

/** A bare or quoted key, decoded: `"p\u0061th"` is `path`. */
function unquote(key: string): string {
  if (key.startsWith("'")) return key.slice(1, -1);
  if (!key.startsWith('"')) return key;
  return key.slice(1, -1).replaceAll(/\\(?:u([0-9A-Fa-f]{4})|U([0-9A-Fa-f]{8})|(.))/g, (_, short, long, other) => {
    const hex: string | undefined = short ?? long;
    return hex === undefined ? other : String.fromCodePoint(Number.parseInt(hex, 16));
  });
}

const keyPath = (text: string): string[] => splitTopLevel(text, ".").map(unquote);

// A fixed locale: a snapshot is compared with what a later process computes.
const byText = (a: string, b: string): number => a.localeCompare(b, "en");

interface Assignment {
  path: string[];
  value: string;
}

/** `key = value` as full key paths, with inline tables opened up. */
function assignments(statement: string, table: string[]): Assignment[] {
  const [key = "", ...rest] = splitTopLevel(statement, "=");
  const path = [...table, ...keyPath(key)];
  const value = rest.join("=");
  if (!value.startsWith("{")) return [{ path, value }];
  const entries = splitTopLevel(value.slice(1, -1), ",").filter((entry) => entry !== "");
  return entries.flatMap((entry) => assignments(entry, path));
}

/**
 * One canonical string per dependency that names a `path`, `git` or `registry` source, holding all of
 * its settings. Covers `[dependencies]`, `[dependencies.x]`, inline tables and dotted keys.
 */
export function dependencySources(source: string): string[] {
  const settings = new Map<string, Assignment[]>();
  let table: string[] = [];
  for (const statement of tomlStatements(source)) {
    if (statement.startsWith("[")) {
      const brackets = statement.startsWith("[[") ? 2 : 1;
      table = keyPath(statement.slice(brackets, -brackets).trim());
      continue;
    }
    for (const { path, value } of assignments(statement, table)) {
      const [root, name, ...fields] = path;
      if (root !== "dependencies" || name === undefined) continue;
      settings.set(name, [...(settings.get(name) ?? []), { path: fields, value }]);
    }
  }
  return [...settings]
    .filter(([, fields]) => fields.some((field) => SOURCE_KEYS.has(field.path[0] ?? "")))
    .map(([name, fields]) => JSON.stringify([name, fields.map((field) => JSON.stringify(field)).sort(byText)]))
    .sort(byText);
}

/** Everything in a Cargo.toml that the Porter may not change. */
export function outsideDependencies(source: string): string {
  let inDependencies = false;
  const kept = tomlStatements(source).filter((statement) => {
    if (statement.startsWith("[")) inDependencies = DEPENDENCIES.test(statement);
    return !inDependencies;
  });
  return JSON.stringify(kept);
}
