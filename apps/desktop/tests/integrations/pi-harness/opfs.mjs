import { FileError } from "@earendil-works/pi-agent-core";
import { basename, dirname, join, resolve } from "pathe";
// Research-only byte backend on a disposable origin. Pi owns session encoding and
// transaction ordering. Multi-tab ownership and bounded retention are not implemented here.
async function createProbeFileSystem() {
  const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("tylina-pi-probe", { create: true });
  const faults = { writes: false, appends: 0, bytes: 0 };
  const absolute = (path) => resolve("/", path);
  const directory = async (path, create = false) => {
    let current = root;
    for (const part of absolute(path).split("/").filter(Boolean)) current = await current.getDirectoryHandle(part, { create });
    return current;
  };
  const file = async (path, create = false) => (await directory(dirname(absolute(path)), create)).getFileHandle(basename(path), { create });
  const guard = async (path, context, operation) => {
    try {
      context.abortSignal?.throwIfAborted();
      return { ok: true, value: await operation() };
    } catch (error) {
      const name = error instanceof DOMException ? error.name : "";
      return { ok: false, error: error instanceof FileError ? error : new FileError(
        name === "NotFoundError" ? "not_found" : name === "AbortError" ? "aborted" : "unknown",
        error instanceof Error ? error.message : String(error),
        path
      ) };
    }
  };
  const info = async (path) => {
    path = absolute(path);
    try {
      const value = await (await file(path)).getFile();
      return { name: basename(path), path, kind: "file", size: value.size, mtimeMs: value.lastModified };
    } catch (error) {
      if (!(error instanceof DOMException) || !["TypeMismatchError", "NotFoundError"].includes(error.name)) throw error;
      await directory(path);
      return { name: basename(path), path, kind: "directory", size: 0, mtimeMs: 0 };
    }
  };
  const write = async (path, content, append) => {
    if (faults.writes) throw new FileError("permission_denied", "Injected OPFS write failure", path);
    const handle = await file(path, true);
    const stream = await handle.createWritable({ keepExistingData: append });
    try {
      if (append) await stream.seek((await handle.getFile()).size);
      await stream.write(typeof content === "string" ? content : Uint8Array.from(content));
      await stream.close();
      faults.appends += Number(append);
      faults.bytes += typeof content === "string" ? new TextEncoder().encode(content).length : content.byteLength;
    } catch (error) {
      await stream.abort().catch(() => void 0);
      throw error;
    }
  };
  const fs = {
    cwd: "/",
    absolutePath: (path, context) => guard(path, context, () => absolute(path)),
    joinPath: (parts, context) => guard(parts.join("/"), context, () => join(...parts)),
    readTextFile: (path, context) => guard(path, context, async () => (await (await file(path)).getFile()).text()),
    readTextLines: (path, options, context) => guard(path, context, async () => {
      const stream = (await (await file(path)).getFile()).stream().pipeThrough(new TextDecoderStream());
      const reader = stream.getReader(), lines = [];
      let pending = "";
      try {
        while (lines.length < (options?.maxLines ?? Infinity)) {
          const part = await reader.read();
          if (part.done) {
            if (pending) lines.push(pending);
            break;
          }
          pending += part.value;
          let index;
          while (lines.length < (options?.maxLines ?? Infinity) && (index = pending.indexOf("\n")) >= 0) {
            lines.push(pending.slice(0, index));
            pending = pending.slice(index + 1);
          }
        }
        return lines;
      } finally {
        await reader.cancel();
      }
    }),
    readBinaryFile: (path, context) => guard(path, context, async () => new Uint8Array(await (await (await file(path)).getFile()).arrayBuffer())),
    writeFile: (path, content, context) => guard(path, context, () => write(path, content, false)),
    appendFile: (path, content, context) => guard(path, context, () => write(path, content, true)),
    renameFile: (source, destination, context) => guard(source, context, async () => {
      const handle = await file(source);
      if (!handle.move) throw new FileError("not_supported", "OPFS atomic move is unavailable", source);
      await handle.move(await directory(dirname(destination), true), basename(destination));
    }),
    fileInfo: (path, context) => guard(path, context, () => info(path)),
    listDir: (path, context) => guard(path, context, async () => {
      const entries = [];
      for await (const name of (await directory(path)).keys()) entries.push(await info(join(path, name)));
      return entries;
    }),
    canonicalPath: (path, context) => guard(path, context, async () => (await info(path)).path),
    exists: (path, context) => guard(path, context, async () => {
      try {
        await info(path);
        return true;
      } catch (error) {
        if (error instanceof DOMException && error.name === "NotFoundError") return false;
        throw error;
      }
    }),
    createDir: (path, options, context) => guard(path, context, async () => {
      if (options?.recursive === false) await (await directory(dirname(path))).getDirectoryHandle(basename(path), { create: true });
      else await directory(path, true);
    }),
    remove: (path, options, context) => guard(path, context, async () => {
      try {
        await (await directory(dirname(path))).removeEntry(basename(path), { recursive: options?.recursive });
      } catch (error) {
        if (!options?.force || !(error instanceof DOMException) || error.name !== "NotFoundError") throw error;
      }
    }),
    createTempDir: (prefix, context) => guard("/tmp", context, async () => {
      const path = join("/tmp", `${prefix ?? "tmp-"}${crypto.randomUUID()}`);
      await directory(path, true);
      return path;
    }),
    createTempFile: (options, context) => guard("/tmp", context, async () => {
      const path = join("/tmp", `${options?.prefix ?? ""}${crypto.randomUUID()}${options?.suffix ?? ""}`);
      await write(path, "", false);
      return path;
    }),
    async cleanup() {
    }
  };
  return { fs, faults };
}
export {
  createProbeFileSystem
};
