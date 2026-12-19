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

/** Everything in a Cargo.toml that the Porter may not change. */
export function outsideDependencies(source: string): string {
  let inDependencies = false;
  const kept = tomlStatements(source).filter((statement) => {
    if (statement.startsWith("[")) inDependencies = DEPENDENCIES.test(statement);
    return !inDependencies;
  });
  return JSON.stringify(kept);
}
