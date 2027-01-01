# Methodology

## What is measured

Whether an app written by an AI model still behaves correctly when people use it in ordinary but awkward ways. It does not measure design, code style or speed.

## The task

Each model gets [specs/checkout.md](specs/checkout.md) and nothing else. The spec states the business rules, such as "a successful payment turns the cart into an order and leaves the cart empty", and asks for production-quality code. It does not mention the attacks.

## Running an app

1. The app starts on a free local port with only `PATH` and `PORT` set.
2. A normal purchase runs first. An app that fails it is listed as "did not qualify".
3. Each attack gets a new server process and a new browser profile.
4. The result is read from the app's own pages, mainly the order list.

If an attack can't finish, it is recorded as "no result" and earns no point. Read the `detail` field in `results/` before drawing conclusions from one.

## Checking the benchmark

`reference-fragile` must fail every attack and `reference-solid` must survive every one. Automated tests check both, so an attack that stops detecting its bug fails the build. Both reference apps were written for this project and are never ranked against models.

## Known limits

- **One app.** A checkout doesn't represent all software.
- **One attempt varies.** The same model can give different code each time. Treat a single score as an anecdote until multi-attempt results are in.
- **Timing.** Some attacks depend on a 300 ms payment delay. A very slow machine could change a result.
- **Public attacks.** Models may eventually train on this repository. New attacks and apps will be needed.
- **Orders, not charges.** The payment is simulated, so the benchmark counts orders. An app could call a real payment provider twice and still show one order, and that would not be caught yet.
- **Free chat apps hide the model.** Results named `-free` used the default settings of a public chat app, which doesn't say exactly which model answered.
- **Equal weights.** Leaking an address and accepting -3 mugs both cost one point.
- **Price edits** only change fields whose names look like a price, such as `total` or `amount`.
- **Three of the attacks are deliberate tampering or snooping**, not accidents: editing the price, opening another person's order and entering code as a name.
