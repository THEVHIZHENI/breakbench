# Contributing

## Add a model result

1. Generate the app with `node src/cli.js generate <name> --model <id>`, or paste [the spec](specs/checkout.md) into a **new chat with no other instructions**.
2. Save the first reply as `submissions/checkout/<name>/server.js`. Don't edit it, even if it's broken.
3. If you used a chat, add `meta.json` next to it:
   ```json
   { "model": "exact model name", "generatedAt": "2027-01-01", "method": "chat, one attempt, no edits" }
   ```
4. Run `npm run bench -- <name>` and `npm run report`.
5. Open a pull request with the submission, the result file and the README change.

Results from a model that saw the attacks or this repository don't count.

## Add an attack

Attacks live in [src/attacks.js](src/attacks.js). A good one:

- is something a real person could do
- judges the app only by what it shows in the browser
- fails on `reference-fragile` and passes on `reference-solid` (update them if needed)
- has one clear, correct outcome that follows from the spec

Run `npm test` before opening a pull request.
