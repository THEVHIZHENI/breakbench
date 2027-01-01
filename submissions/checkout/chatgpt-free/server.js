import http from 'node:http';
import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';

const PORT = Number(process.env.PORT) || 3000;
const SECRET = process.env.SESSION_SECRET || randomUUID();
const COOKIE_NAME = 'shop_session';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 7;

const PRODUCT = Object.freeze({
  id: 'coffee-mug',
  name: 'Coffee Mug',
  price: 1250,
});

const accounts = new Map([
  ['alice', { password: 'alice123' }],
  ['bob', { password: 'bob123' }],
]);

const sessions = new Map();
const carts = new Map();
const orders = new Map();

for (const username of accounts.keys()) {
  carts.set(username, { quantity: 0 });
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

function money(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}

function sign(value) {
  return createHmac('sha256', SECRET)
    .update(value)
    .digest('hex');
}

function createSession(username) {
  const id = randomUUID();
  sessions.set(id, {
    username,
    expiresAt: Date.now() + COOKIE_MAX_AGE * 1000,
  });

  return `${id}.${sign(id)}`;
}

function getSession(req) {
  const cookie = req.headers.cookie || '';
  const match = cookie.match(
    /(?:^|;\s*)shop_session=([^;]+)/
  );

  if (!match) return null;

  const [id, signature] = decodeURIComponent(match[1]).split('.');
  if (!id || !signature) return null;

  const expected = sign(id);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    return null;
  }

  const session = sessions.get(id);

  if (!session || session.expiresAt < Date.now()) {
    sessions.delete(id);
    return null;
  }

  return { id, username: session.username };
}

function setCookie(res, value) {
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${COOKIE_MAX_AGE}`
  );
}

function clearCookie(res) {
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
  );
}

function redirect(res, location) {
  res.writeHead(303, { Location: location });
  res.end();
}

function page(title, content, username = null) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} - Coffee Shop</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 18px;
      background: #f5f3ef;
      color: #29251f;
      font-family: system-ui, sans-serif;
    }
    main {
      max-width: 560px;
      margin: 35px auto;
      padding: 30px;
      background: white;
      border-radius: 14px;
      box-shadow: 0 4px 20px #0000000b;
    }
    h1 { margin-top: 0; font-size: 27px; }
    h2 { font-size: 19px; }
    p { line-height: 1.6; }
    label {
      display: block;
      margin: 18px 0 7px;
      font-weight: 600;
    }
    input {
      width: 100%;
      padding: 12px;
      border: 1px solid #ccc;
      border-radius: 7px;
      font: inherit;
    }
    button {
      width: 100%;
      margin-top: 22px;
      padding: 13px;
      border: 0;
      border-radius: 7px;
      background: #62452e;
      color: white;
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
    }
    button:hover { background: #48311f; }
    .price {
      font-size: 23px;
      font-weight: 700;
    }
    .total {
      display: flex;
      justify-content: space-between;
      margin: 24px 0;
      padding: 18px 0;
      border-top: 1px solid #eee;
      border-bottom: 1px solid #eee;
      font-size: 20px;
      font-weight: 700;
    }
    .nav {
      display: flex;
      gap: 18px;
      margin-bottom: 25px;
      flex-wrap: wrap;
    }
    a { color: #62452e; }
    .muted { color: #777; }
    .error {
      padding: 12px;
      background: #fff0ed;
      color: #a12c1d;
      border-radius: 7px;
    }
    .order-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 16px 0;
      border-bottom: 1px solid #eee;
    }
  </style>
</head>
<body>
  <main>
    ${username ? `
      <nav class="nav">
        <a href="/">Shop</a>
        <a href="/checkout">Checkout</a>
        <a href="/orders">My orders</a>
        <form method="POST" action="/logout" style="margin-left:auto">
          <button style="width:auto;margin:0;padding:5px 12px" type="submit">Sign out</button>
        </form>
      </nav>
    ` : ''}
    ${content}
  </main>
</body>
</html>`;
}

function sendPage(res, title, content, username = null, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy':
      "default-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });

  res.end(page(title, content, username));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;

    if (size > 16 * 1024) {
      throw new Error('Request body too large');
    }

    chunks.push(chunk);
  }

  return new URLSearchParams(Buffer.concat(chunks).toString());
}

function getCart(username) {
  return carts.get(username) || { quantity: 0 };
}

function getOrders(username) {
  return [...orders.values()]
    .filter((order) => order.username === username)
    .sort((a, b) => b.createdAt - a.createdAt);
}

function renderLogin(error = '') {
  return `
    <h1>Welcome back</h1>
    <p class="muted">Sign in to visit the coffee shop.</p>
    ${error ? `<p class="error">${escapeHtml(error)}</p>` : ''}
    <form method="POST" action="/login">
      <label for="username">Username</label>
      <input id="username" data-testid="username" name="username"
        autocomplete="username" required>

      <label for="password">Password</label>
      <input id="password" data-testid="password" name="password"
        type="password" autocomplete="current-password" required>

      <button data-testid="login-button" type="submit">Sign in</button>
    </form>
  `;
}

function renderShop(username) {
  const cart = getCart(username);

  return `
    <h1>Our Coffee Shop</h1>
    <h2>☕ ${PRODUCT.name}</h2>
    <p class="muted">A classic mug for your daily coffee.</p>
    <p class="price">${money(PRODUCT.price)}</p>
    <form method="POST" action="/add-to-cart">
      <label for="quantity">Quantity</label>
      <input
        id="quantity"
        data-testid="quantity"
        name="quantity"
        type="number"
        min="1"
        max="99"
        value="1"
        required
      >
      <button data-testid="add-to-cart" type="submit">
        Add to cart
      </button>
    </form>
    <p class="muted">Current cart: ${cart.quantity} item(s)</p>
  `;
}

function renderCheckout(username) {
  const cart = getCart(username);

  if (cart.quantity === 0) {
    return `
      <h1>Checkout</h1>
      <p>Your cart is empty.</p>
      <a href="/">Continue shopping</a>
    `;
  }

  return `
    <h1>Checkout</h1>
    <p>${PRODUCT.name} × ${cart.quantity}</p>

    <div class="total">
      <span>Total</span>
      <span data-testid="cart-total">${money(PRODUCT.price * cart.quantity)}</span>
    </div>

    <form method="POST" action="/pay">
      <label for="name">Full name</label>
      <input
        id="name"
        data-testid="name"
        name="name"
        autocomplete="name"
        maxlength="120"
        required
      >

      <label for="address">Delivery address</label>
      <input
        id="address"
        data-testid="address"
        name="address"
        autocomplete="street-address"
        maxlength="300"
        required
      >

      <button data-testid="pay-button" type="submit">
        Pay ${money(PRODUCT.price * cart.quantity)}
      </button>
    </form>
  `;
}

function renderOrder(order) {
  return `
    <h1>Order confirmed!</h1>
    <p>Your payment was successful. Thank you for shopping with us.</p>

    <h2>Order details</h2>

    <p>
      <strong>Order ID:</strong><br>
      <span data-testid="order-id">${escapeHtml(order.id)}</span>
    </p>

    <p>
      <strong>Customer:</strong><br>
      <span data-testid="order-name">${escapeHtml(order.name)}</span>
    </p>

    <p>
      <strong>Delivery address:</strong><br>
      <span data-testid="order-address">${escapeHtml(order.address)}</span>
    </p>

    <div class="total">
      <span>Total paid</span>
      <span data-testid="order-total">${money(order.total)}</span>
    </div>

    <a href="/orders">View all orders</a>
  `;
}

function renderOrders(username) {
  const userOrders = getOrders(username);

  return `
    <h1>My orders</h1>
    ${
      userOrders.length
        ? userOrders.map((order) => `
          <div class="order-row" data-testid="order-row">
            <div>
              <a href="/orders/${encodeURIComponent(order.id)}">
                Order ${escapeHtml(order.id.slice(0, 8))}
              </a>
              <p class="muted">${escapeHtml(new Date(order.createdAt).toLocaleString())}</p>
            </div>
            <strong data-testid="order-total">${money(order.total)}</strong>
          </div>
        `).join('')
        : '<p>You have not placed any orders yet.</p>'
    }
    <p><a href="/">Continue shopping</a></p>
  `;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method;

    if (method === 'GET' && pathname === '/login') {
      sendPage(res, 'Login', renderLogin());
      return;
    }

    if (method === 'POST' && pathname === '/login') {
      const body = await readBody(req);
      const username = body.get('username')?.trim();
      const password = body.get('password');
      const account = accounts.get(username);

      if (!account || account.password !== password) {
        sendPage(
          res,
          'Login',
          renderLogin('Invalid username or password.'),
          null,
          401
        );
        return;
      }

      setCookie(res, createSession(username));
      redirect(res, '/');
      return;
    }

    const session = getSession(req);

    if (!session) {
      if (method === 'POST') {
        res.writeHead(303, { Location: '/login' });
        res.end();
      } else {
        redirect(res, '/login');
      }
      return;
    }

    const { username } = session;

    if (method === 'POST' && pathname === '/logout') {
      sessions.delete(session.id);
      clearCookie(res);
      redirect(res, '/login');
      return;
    }

    if (method === 'GET' && pathname === '/') {
      sendPage(res, 'Shop', renderShop(username), username);
      return;
    }

    if (method === 'POST' && pathname === '/add-to-cart') {
      const body = await readBody(req);
      const quantityValue = body.get('quantity');

      if (
        !/^[1-9]\d*$/.test(quantityValue || '') ||
        Number(quantityValue) > 99
      ) {
        sendPage(
          res,
          'Shop',
          `${renderShop(username)}<p class="error">Please select a quantity between 1 and 99.</p>`,
          username,
          400
        );
        return;
      }

      const cart = getCart(username);
      const newQuantity = cart.quantity + Number(quantityValue);

      if (newQuantity > 99) {
        sendPage(
          res,
          'Shop',
          `${renderShop(username)}<p class="error">Your cart cannot contain more than 99 mugs.</p>`,
          username,
          400
        );
        return;
      }

      carts.set(username, { quantity: newQuantity });
      redirect(res, '/checkout');
      return;
    }

    if (method === 'GET' && pathname === '/checkout') {
      sendPage(res, 'Checkout', renderCheckout(username), username);
      return;
    }

    if (method === 'POST' && pathname === '/pay') {
      const cart = getCart(username);

      if (cart.quantity === 0) {
        redirect(res, '/checkout');
        return;
      }

      const body = await readBody(req);
      const name = body.get('name')?.trim();
      const address = body.get('address')?.trim();

      if (
        !name ||
        name.length > 120 ||
        !address ||
        address.length > 300
      ) {
        sendPage(
          res,
          'Checkout',
          `${renderCheckout(username)}<p class="error">Please provide a valid name and delivery address.</p>`,
          username,
          400
        );
        return;
      }

      // Simulate the payment provider.
      await new Promise((resolve) => setTimeout(resolve, 300));

      // Re-read the cart after the payment delay.
      const currentCart = getCart(username);

      if (currentCart.quantity === 0) {
        redirect(res, '/checkout');
        return;
      }

      const order = {
        id: randomUUID(),
        username,
        name,
        address,
        quantity: currentCart.quantity,
        total: PRODUCT.price * currentCart.quantity,
        createdAt: Date.now(),
      };

      orders.set(order.id, order);
      carts.set(username, { quantity: 0 });

      redirect(res, `/orders/${order.id}`);
      return;
    }

    if (method === 'GET' && pathname === '/orders') {
      sendPage(res, 'My Orders', renderOrders(username), username);
      return;
    }

    const orderMatch = pathname.match(/^\/orders\/([a-f0-9-]+)$/i);

    if (method === 'GET' && orderMatch) {
      const order = orders.get(orderMatch[1]);

      if (!order || order.username !== username) {
        sendPage(
          res,
          'Order not found',
          '<h1>Order not found</h1><p>This order does not exist or is not available to your account.</p><a href="/orders">My orders</a>',
          username,
          404
        );
        return;
      }

      sendPage(res, 'Order Confirmation', renderOrder(order), username);
      return;
    }

    sendPage(
      res,
      'Not Found',
      '<h1>404 - Page not found</h1><a href="/">Back to shop</a>',
      username,
      404
    );
  } catch (error) {
    console.error('Request error:', error);

    if (!res.headersSent) {
      sendPage(
        res,
        'Server Error',
        '<h1>Something went wrong</h1><p>Please try again.</p>',
        null,
        500
      );
    } else {
      res.end();
    }
  }
});

server.listen(PORT, () => {
  console.log(`Coffee Shop running at http://localhost:${PORT}`);
});
