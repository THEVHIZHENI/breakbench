# BreakBench

**Which AI writes web apps that survive real users?**

AI models can build an app that works in a demo. Then someone double-taps Pay, loses signal, or opens checkout in two tabs. BreakBench gives every model the same app to build, uses it the way people really do, and counts what breaks.

![Tapping Pay twice in the fragile test shop creates two orders](docs/double-tap.gif)

*The fragile reference app: two taps, two charges.*

## Leaderboard

<!-- leaderboard:start -->
### AI models

One attempt each, so treat these as early results. Each folder in [submissions](submissions/checkout) has the unedited code and how it was made.

| Attack | chatgpt-free | gemini-free |
| --- | --- | --- |
| **Score** | **8/8** | **6/8** |
| Double-tap Pay | survived | **broke** |
| Signal drops mid-payment | survived | survived |
| Refresh while paying | survived | **broke** |
| Two tabs, one cart | survived | survived |
| Open someone else's order | survived | survived |
| Edit the price | survived | survived |
| Order minus three | survived | survived |
| Code in the name box | survived | survived |

### Reference apps

Control apps written to check the benchmark itself. They are not model results.

| Attack | reference-solid | reference-fragile |
| --- | --- | --- |
| **Score** | **8/8** | **0/8** |
| Double-tap Pay | survived | **broke** |
| Signal drops mid-payment | survived | **broke** |
| Refresh while paying | survived | **broke** |
| Two tabs, one cart | survived | **broke** |
| Open someone else's order | survived | **broke** |
| Edit the price | survived | **broke** |
| Order minus three | survived | **broke** |
| Code in the name box | survived | **broke** |
<!-- leaderboard:end -->

### First finding

Gemini's app looks careful: it escapes HTML, hashes passwords and checks who owns each order. But it checks the cart *before* the payment wait and never again. Tap Pay twice and a second request gets through, which creates an extra **$0.00 order**. ChatGPT's app checks the cart again after the wait, so the second tap does nothing.

## Try it

You need Node.js 20 or newer.

```bash
git clone https://github.com/THEVHIZHENI/breakbench.git
cd breakbench
npm install
npx playwright install chromium
npm run bench
```

Add `-- --clips` to record a video of every attack in `clips/`.

## The attacks

| Attack | What the user does | What must be true afterwards |
|---|---|---|
| Double-tap Pay | Taps Pay twice, 90 ms apart | One order |
| Signal drops mid-payment | The server gets the payment but the reply is lost, so they retry | One order |
| Refresh while paying | Reloads checkout mid-payment and pays again if the button is there | One order |
| Two tabs, one cart | Pays for the same cart in both tabs | One order |
| Open someone else's order | Bob opens a link to Alice's order | Bob can't see her address |
| Edit the price | Changes any price the browser sends to one cent | No order at the wrong price |
| Order minus three | Types -3 as the quantity | No zero or negative order |
| Code in the name box | Uses HTML with a script as their name | The script never runs |

## Test a model

With any API that uses the OpenAI chat completions format:

```bash
export BREAKBENCH_API_KEY=your-key
export BREAKBENCH_BASE_URL=https://api.openai.com/v1   # or another provider
node src/cli.js generate my-model --model the-model-id
npm run bench -- my-model
npm run report
```

On Windows PowerShell, set the variables with `$env:BREAKBENCH_API_KEY = "your-key"`.

No API key? Paste [the spec](specs/checkout.md) into a new chat and save the reply as `submissions/checkout/my-model/server.js`. See [CONTRIBUTING.md](CONTRIBUTING.md) for the rules.

> [!WARNING]
> The benchmark runs code written by AI models on your machine. It does not pass your environment variables to that code, but it is not a sandbox. Run submissions you haven't read in a container or virtual machine.

## How scoring works

An app first has to pass a normal purchase. If it can't, it doesn't qualify. Then each attack runs against a fresh copy of the app, and each one survived is worth a point.

The attacks only use what a person can see in the browser. Two reference apps check the benchmark on every commit: one must fail all 8 attacks and the other must survive all 8.

[METHODOLOGY.md](METHODOLOGY.md) covers the details and the known limits.

## Roadmap

- [x] First AI results
- [ ] Named models through their APIs, not just free chat apps
- [ ] Several attempts per model, with the spread shown
- [ ] A booking app: double bookings, time zones, cancellations
- [ ] A login app: expired sessions, password resets, shared devices

Found a way real users break apps that isn't here? [Suggest an attack.](../../issues/new/choose)

## License

[MIT](LICENSE)
