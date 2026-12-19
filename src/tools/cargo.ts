// `cargo fetch`, so that later builds need no network.
import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export interface CargoFetch {
  /** Absolute path of cargo. */
  cargo: string;
  crateDir: string;
  cargoHome: string;
  /** Cargo reads `.cargo/config` from its working folder upwards, so not one the Porter can write. */
  cwd: string;
  env: NodeJS.ProcessEnv;
}

/** Fills `cargoHome` with the crate's dependencies. Throws when cargo cannot. */
export async function cargoFetch({ cargo, crateDir, cargoHome, cwd, env }: CargoFetch): Promise<void> {
  mkdirSync(cargoHome, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  const args = ["fetch", "--manifest-path", join(crateDir, "Cargo.toml")];
  const options = { cwd, env: { ...env, CARGO_HOME: cargoHome }, maxBuffer: 16 * 1024 * 1024 };
  await new Promise<void>((resolve, reject) => {
    execFile(cargo, args, options, (error, _stdout, stderr) => {
      if (error === null) return resolve();
      reject(new Error(`cargo fetch failed for ${cargoHome}: ${String(stderr).slice(-2000) || error.message}`));
    });
  });
}
