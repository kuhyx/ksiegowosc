# The repo lets no private data out

- All the world can read the repo: each file, name and message.
- The books hold the data of a real firm, and that data stays here.
- `tools/privacy` reads what you want to send, and it stops private data.

## Each way out has a check

| `commit` | `.githooks/pre-commit` reads the staged files, their names and the name you sign with. |
| --- | --- |
| `message` | `.githooks/commit-msg` reads the text of the commit. |
| `push` | `.githooks/pre-push` reads each commit that GitHub lacks. |
| `CI` | `.github/workflows/privacy.yml` reads all the commits once more. |

- The push check reads each old version of a file too.
- So a value still stops the push when a later commit took it out.
- The check also reads the branch name, the tag and your name.
- You must sign each commit with a `noreply` mail from GitHub.
- The hook stops the push when the check needs more than 10 seconds.
- You can skip the commit check with `--no-verify`.
- The push check then finds the value.
- You turn the hooks on once in each copy of the repo:

```sh
git config core.hooksPath .githooks
git config user.email 1234567+you@users.noreply.github.com
```

## The check knows your real values

- The check reads the private folders of this PC each time it runs.
- It reads `~/.config/ksiegowosc` and `~/.local/share/ksiegowosc`.
- It takes the names, accounts, sums, mails and days from there.
- So it knows a new bill or bank line at once.
- It keeps no copy of a value, and it hides most of it.
- The check stops each push from a PC that lacks these folders.
- `~/.config/ksiegowosc/privacy.json` can hold three lists:

| `roots` | This list names more folders to read, by their path from your home. |
| --- | --- |
| `public` | This list holds values that the world knows, like a sum in the law. |
| `never` | This list names old commits that must stay here. |

## You list each value that looks real

- Some text looks like the data of a real firm.
- The check finds each `NIP`, `PESEL`, `REGON`, bank account, card and phone.
- It finds each mail, key and sum too.
- It also finds a home path, a `duckdns` host and a post code.
- It can not tell who has them, so it stops them all.
- So write a value that no one has: `1111111111`, `jan@example.com`, `100,00`.
- Some tests need a fake value that fits the rules.
- You add such a value to the list:

```sh
bun tools/privacy/src/cli.ts allow amount 12345
```

- `tools/privacy/known.txt` holds the list.
- `allow` does not take a real value.
- The check stops a real value on the list too.
- Each new image needs a line with its hash.
- The check can not read an image, so you look at it first.

## You can run it by hand

```sh
bun tools/privacy/src/cli.ts tree       # it reads the files on the disk
bun tools/privacy/src/cli.ts history    # it reads each commit of this branch
```

- With `--no-live` it does not read the private folders.
- CI runs it so, as it has no such folders.
