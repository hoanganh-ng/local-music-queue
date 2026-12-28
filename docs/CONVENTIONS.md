# Conventions

How we write, secure and commit code.

Breaking a sentence marked **[auto]** must make `pnpm check` fail, from the first code on. Review covers the rest.

## Code

- TypeScript in strict mode. No written `any`, no `value!`, no `@ts-ignore`. **[auto]**
- Files `kebab-case`; types and page components `PascalCase`; other functions and values `camelCase`. No `I` prefix. **[auto]**
- Named exports only, except where a platform or tool needs a default, such as the Worker entry file. **[auto]**
- IDs have their own types, so a room ID cannot be passed as a person ID.
- Anything from outside, including `JSON.parse`, is `unknown` until validated where it enters: messages, `yt-dlp` output, saved data, environment.
- **One purpose each.** A file holds one thing; a function does one job. A class with its methods is one thing. Small types and functions stay beside the only code that uses them.
- Split when a part has its own purpose and a clear name, never just to get under a limit.
- Size is a backstop: 50 lines per function (100 in page component files), 300 per file, not counting blank lines. Tests are exempt. **[auto]** A rare exception needs a Biome suppression comment stating why.
- Nothing named `utils`, `helpers`, `manager` or `common`.
- Comments explain why, not what.

## Security

- No secrets in the repository. Never reuse keys from old commits.
- Turn links into validated video IDs where they enter. The player accepts only those IDs and search text.
- Never build a shell command from text. Pass arguments as a list, and never let input be read as a `yt-dlp` option.
- Do not log tokens, cookies or emails.

## Git

- Branch from `dev` and merge back through a pull request.
- One purpose per commit, with a message like `feat: ...` or `fix: ...`. `pnpm check` passes before every pull request.
- `main` still holds the old app. Leave it alone until the first release is decided.

## Tools

pnpm workspaces, TypeScript, Vitest for tests, Biome for formatting and lint, dependency-cruiser for layers. `pnpm check` runs them all.
