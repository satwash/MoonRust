// The `rust-anything` the Porter finds on its PATH: see "Porter wrapper" in docs/ARCHITECTURE.md.
import { realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { atomicWrite } from "../state/files.ts";

export interface PorterWrapper {
  /** Folder that goes first on the Porter's PATH. */
  binDir: string;
  /** Absolute path of the real rust-anything. */
  realBin: string;
  crateDir: string;
  /** Where refused calls are appended. Must be writable from the Porter's sandbox. */
  logFile: string;
}

const quote = (value: string): string => `'${value.replaceAll("'", String.raw`'\''`)}'`;

function script(real: string, crate: string, log: string): string {
  return `#!/bin/sh
# Written by Moonrust. Passes 'build <crate>', 'refresh <crate>' and 'diff <crate> --json' for one crate, nothing else.
unset CDPATH
real=${quote(real)}
crate=${quote(crate)}
log=${quote(log)}

same_crate() {
  [ -n "$1" ] && [ -d "$1" ] && [ "$(cd -P -- "$1" 2>/dev/null && pwd -P)" = "$crate" ]
}

if [ "$#" -eq 2 ] && { [ "$1" = build ] || [ "$1" = refresh ]; } && same_crate "$2"; then
  exec "$real" "$@"
fi
if [ "$#" -eq 3 ] && [ "$1" = diff ] && [ "$3" = --json ] && same_crate "$2"; then
  exec "$real" "$@"
fi

mkdir -p "$(dirname "$log")"
printf '%s refused: rust-anything %s\\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(printf '%s' "$*" | tr '\\r\\n' '  ')" >>"$log"
echo "rust-anything: only 'build <crate>', 'refresh <crate>' and 'diff <crate> --json' are allowed here, for your own crate" >&2
exit 1
`;
}

/** Writes `<binDir>/rust-anything` for one unit and returns its path. */
export function writePorterWrapper({ binDir, realBin, crateDir, logFile }: PorterWrapper): string {
  const path = join(binDir, "rust-anything");
  if (!isAbsolute(realBin) || resolve(realBin) === resolve(path)) {
    throw new Error(`porter wrapper: not an absolute path to the real rust-anything: ${realBin}`);
  }
  atomicWrite(path, script(realBin, realpathSync(crateDir), resolve(logFile)), 0o700);
  return path;
}
