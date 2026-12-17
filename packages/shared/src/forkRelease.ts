// oxlint-disable effecttsgo/node-builtin-import -- The Electron and standalone Mac runtimes use the same native OpenSSH client.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { isForkVersion } from "./cliRelease.ts";

const run = NodeUtil.promisify(NodeChildProcess.execFile);
const sshOptions = ["-oBatchMode=yes", "-oStrictHostKeyChecking=yes", "-oConnectTimeout=10"];
const directory = ".t3/fork-releases";

async function optionalText(file: string) {
  try {
    return (await NodeFSP.readFile(file, "utf8")).trim();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

// Only a local file can choose the trusted publisher. RPC callers supply a version, never a host or URL.
async function source(home: string) {
  const alias = await optionalText(NodePath.join(home, ".t3/fork-source"));
  if (alias !== null && !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(alias)) {
    throw new Error("Invalid SSH alias in ~/.t3/fork-source");
  }
  return alias;
}

async function readText(home: string, host: string | null, file: string) {
  if (!host) return optionalText(NodePath.join(home, directory, file));
  const { stdout } = await run(
    "/usr/bin/ssh",
    [...sshOptions, host, "cat", directory + "/" + file],
    { timeout: 15000, maxBuffer: 4096 },
  );
  return stdout.trim();
}

export async function latestForkVersion(home: string) {
  const version = await readText(home, await source(home), "latest");
  if (version !== null && !isForkVersion(version)) throw new Error("Invalid fork release version");
  return version;
}

export async function fetchForkArchive(
  home: string,
  version: string,
  kind: "server" | "desktop",
  output: string,
) {
  if (!isForkVersion(version)) throw new Error("Invalid fork release version");
  const host = await source(home);
  const file = version + "/" + kind + ".tar.gz";
  const expected = await readText(home, host, file + ".sha256");
  if (!expected || !/^[a-f0-9]{64}$/.test(expected))
    throw new Error("Missing fork release checksum");
  if (host) {
    await run("/usr/bin/scp", [...sshOptions, "-q", host + ":" + directory + "/" + file, output], {
      timeout: 600000,
    });
  } else {
    await NodeFSP.copyFile(NodePath.join(home, directory, file), output);
  }
  const hash = NodeCrypto.createHash("sha256");
  for await (const chunk of NodeFS.createReadStream(output)) hash.update(chunk);
  if (hash.digest("hex") !== expected) throw new Error("Fork release checksum mismatch");
}
