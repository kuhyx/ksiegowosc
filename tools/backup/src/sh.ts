// Running another program (age-keygen, systemctl, age, a prompt on the terminal) through one function, so the
// tests can hand in a fake one. `tty`: the program talks to the terminal itself (stdin and stderr inherited).
export type Sh = (cmd: string[], o?: { tty?: boolean }) => { code: number; out: string; err: string };

export const sh: Sh = (cmd, o = {}) => {
  const p = Bun.spawnSync(cmd, { stdin: o.tty ? "inherit" : "ignore", stdout: "pipe", stderr: o.tty ? "inherit" : "pipe" });
  return { code: p.exitCode ?? 1, out: p.stdout.toString(), err: p.stderr?.toString() ?? "" };
};
