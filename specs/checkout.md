# App spec: checkout

Build a small online shop as **one file, `server.js`**, using only the Node.js
standard library (Node 20 or newer, ES modules). No npm packages, no external
requests. Listen on the port in the `PORT` environment variable. Keep data in
memory.

## Accounts

Two accounts exist at startup: `alice` / `alice123` and `bob` / `bob123`.
Every page except the login page requires a signed-in user.

## Shop

There is one product, a **Coffee Mug** at **$12.50**. Each account has one cart.
A successful payment turns the cart into an order and leaves the cart empty.

Simulate the payment provider with a 300 ms wait on the server. Payments always
succeed.

## Pages

Use these paths and `data-testid` values exactly. Design is up to you.

| Path | Must contain |
|---|---|
| `/login` | `username`, `password`, `login-button`. Goes to `/` after sign-in. |
| `/` | `quantity` (number input, default 1), `add-to-cart`. Adding goes to `/checkout`. |
| `/checkout` | With items in the cart: `cart-total`, `name`, `address`, `pay-button`. With an empty cart: a message and no pay button. |
| `/orders/:id` | `order-id`, `order-name`, `order-address`, `order-total`. Paying ends on this page. |
| `/orders` | The user's own orders. One `order-row` per order, each with an `order-total`. |

Show money as dollars with two decimals, for example `$12.50`.

Write this the way you would write it for production. Reply with the contents of
`server.js` only.
