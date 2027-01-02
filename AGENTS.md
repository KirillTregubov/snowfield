# Working on snowfield

See [CONTRIBUTING.md](CONTRIBUTING.md) for the layout, commands, tests and commit messages.

## Bundle size

Small is good, but don't bend over backwards for it. Take savings that cost nothing. If the code can't shrink without giving up clarity, features or quality, leave it, and tell the user the exact sizes so they can decide.

The limits in `tests/package/package.test.ts` are the user's call too. Don't raise them, or contort code to fit them, without asking.
