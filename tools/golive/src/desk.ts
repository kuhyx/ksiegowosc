// The PC side of `ksef read-key`: open a page in your browser, read and clear the clipboard (X11, xclip), and a
// hidden line from the terminal that can be stopped (the clipboard may bring the token first). Each takes its
// command, so the tests run harmless ones.

/** Opens the page in your own browser (xdg-open), not waiting for it. */
export function openUrl(url: string, cmd = ["xdg-open"]): boolean {
  try {
    Bun.spawn([...cmd, url], { stdio: ["ignore", "ignore", "ignore"] }).unref();
    return true;
  } catch {
    return false;
  }
}

/** What the clipboard holds; null when it can't be read (no xclip, no X). */
export function clipboard(cmd = ["xclip", "-o", "-selection", "clipboard"]): string | null {
  try {
    const r = Bun.spawnSync(cmd, { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
    return r.exitCode === 0 ? r.stdout.toString() : null;
  } catch {
    return null;
  }
}

/** Empties the clipboard, so the token does not stay there. */
export function clearClipboard(cmd = ["xclip", "-selection", "clipboard", "-i", "/dev/null"]): void {
  try {
    Bun.spawnSync(cmd, { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
  } catch { /* nothing to clear with */ }
}

export interface Line {
  /** The line typed (no echo); "" when the terminal closed. */
  done: Promise<string>;
  /** Stops waiting and turns the echo back on. */
  stop: () => void;
}

const HIDDEN = (prompt: string) => ["bash", "-c", 'read -rs -p "$1" v </dev/tty || exit 1; echo >&2; printf %s "$v"', "_", prompt];
const ECHO_ON = ["bash", "-c", "stty echo </dev/tty 2>/dev/null; true"];

/** A hidden line from the terminal, read while we also watch the clipboard. */
export function hiddenLine(prompt: string, cmd = HIDDEN(prompt), restore = ECHO_ON): Line {
  const p = Bun.spawn(cmd, { stdin: "inherit", stdout: "pipe", stderr: "inherit" });
  let stopped = false;
  const done = (async () => {
    const text = await new Response(p.stdout).text();
    return (await p.exited) === 0 ? text.trim() : "";
  })();
  return {
    done,
    stop: () => {
      if (stopped) return;
      stopped = true;
      p.kill();
      Bun.spawnSync(restore, { stdin: "inherit", stdout: "ignore", stderr: "ignore" });
    },
  };
}
