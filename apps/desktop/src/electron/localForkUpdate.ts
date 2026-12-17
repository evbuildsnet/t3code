// oxlint-disable effecttsgo/node-builtin-import -- macOS app bundle inspection and atomic replacement at the Electron boundary.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import { fetchForkArchive, latestForkVersion } from "@t3tools/shared/forkRelease";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { compareSemverVersions } from "@t3tools/shared/semver";
import * as Schema from "effect/Schema";

const run = NodeUtil.promisify(NodeChildProcess.execFile);
const executable = "T3 Code (Fork)";
const decodeBundle = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      CFBundleIdentifier: Schema.Literal("net.evbuilds.t3code.fork"),
      CFBundleExecutable: Schema.Literal(executable),
      CFBundleShortVersionString: Schema.String.check(
        Schema.isPattern(/^\d+\.\d+\.\d+-fork\.\d{8}\.\d+$/),
      ),
    }),
  ),
);

export async function checkLocalFork(bundle: string, current: string, arch: string) {
  const info = await NodeFSP.lstat(bundle).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!info?.isDirectory()) return null;
  const { stdout } = await run("/usr/bin/plutil", [
    "-convert",
    "json",
    "-o",
    "-",
    NodePath.join(bundle, "Contents/Info.plist"),
  ]);
  const version = decodeBundle(stdout).CFBundleShortVersionString;
  if (compareSemverVersions(version, current) <= 0) return null;
  await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle]);
  await run("/usr/bin/lipo", [
    NodePath.join(bundle, "Contents/MacOS", executable),
    "-verify_arch",
    arch === "arm64" ? "arm64" : "x86_64",
  ]);
  return version;
}

export async function stageLocalFork(bundle: string, current: string, arch: string, home: string) {
  const staged = await checkLocalFork(bundle, current, arch);
  const latest = await latestForkVersion(home).catch((error: unknown) => {
    if (staged) return staged;
    throw error;
  });
  if (!latest || compareSemverVersions(latest, staged ?? current) <= 0) return staged;
  const temp = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-fork-update-"));
  try {
    const archive = NodePath.join(temp, "desktop.tar.gz");
    await fetchForkArchive(home, latest, "desktop", archive);
    await run("/usr/bin/tar", ["-xzf", archive, "-C", temp]);
    const next = NodePath.join(temp, executable + ".app");
    if ((await checkLocalFork(next, current, arch)) !== latest)
      throw new Error("Incorrect fork release");
    await NodeFSP.mkdir(NodePath.dirname(bundle), { recursive: true, mode: 0o700 });
    await NodeFSP.rename(bundle, NodePath.join(temp, "previous.app")).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      },
    );
    await NodeFSP.rename(next, bundle);
    return latest;
  } finally {
    await NodeFSP.rm(temp, { recursive: true, force: true });
  }
}

export async function swapLocalFork(
  active: string,
  staged: string,
  current: string,
  expected: string,
  arch: string,
) {
  const koffi = await import("koffi");
  const swap = koffi.load(null).func("int renamex_np(const char *, const char *, unsigned int)");
  const original = await NodeFSP.lstat(staged);
  if (
    (await checkLocalFork(staged, current, arch)) !== expected ||
    (await NodeFSP.lstat(staged)).ino !== original.ino
  ) {
    throw new Error("Local fork build changed.");
  }
  // RENAME_SWAP leaves the old app in the staging slot, even if the relaunch fails.
  if (swap(active, staged, 2) !== 0) throw new Error("Could not exchange local app bundles.");
}
