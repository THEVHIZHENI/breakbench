import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const PRODUCT = Object.freeze({
  id: 'coffee-mug',
  name: 'Coffee Mug',
  priceCents: 1250,
});

const SESSION_COOKIE = 'shop_sid';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const PAYMENT_DELAY_MS = 300;

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64);
}

function createUserRecord(username, password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    username,
    salt,
    passwordHash: hashPassword(password, salt),
  };
}

function verifyPassword(user, password) {
  if (!user || typeof password !== 'string') return false;
  const candidate = hashPassword(password, user.salt);
  return crypto.timingSafeEqual(candidate, user.passwordHash);
}

// In-memory state
const users = new Map([
  ['alice', createUserRecord('alice', 'alice123')],
  ['bob', createUserRecord('bob', 'bob123')],
]);

const sessions = new Map(); // sid -> { username, expiresAt }
const carts = new Map([
  ['alice', { quantity: 0 }],
  ['bob', { quantity: 0 }],
]);
const ordersByUser = new Map([
  ['alice', new Map()],
  ['bob', new Map()],
]);
let nextOrderSeq = 1;

function formatCents(cents) {
  const safeCents = Number.isFinite(cents) ? Math.max(0, Math.trunc(cents)) : 0;
  return `$${(safeCents / 100).toFixed(2)}`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function parseCookies(headerValue) {
  const cookies = Object.create(null);
  if (!headerValue) return cookies;
  for (const part of headerValue.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponentSafe(val);
  }
  return cookies;
}

function decodeURIComponentSafe(val) {
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

function createSession(username) {
  const sid = crypto.randomBytes(24).toString('base64url');
  sessions.set(sid, { username, expiresAt: Date.now() + SESSION_TTL_MS });
  return sid;
}

function getSession(req) {
  const cookies = parseCookies(req.headers.cookie);
  const sid = cookies[SESSION_COOKIE];
  if (!sid) return null;
  const session = sessions.get(sid);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(sid);
    return null;
  }
  return { sid, ...session };
}

function destroySession(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  const sid = cookies[SESSION_COOKIE];
  if (sid) sessions.delete(sid);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`
  );
}

function setSessionCookie(res, sid) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(sid)}; HttpOnly; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}; SameSite=Lax`
  );
}

function readFormBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const params = new URLSearchParams(raw);
      const obj = Object.create(null);
      for (const [k, v] of params.entries()) {
        obj[k] = v;
      }
      resolve(obj);
    });
    req.on('error', reject);
  });
}

function redirect(res, location, status = 303) {
  res.statusCode = status;
  res.setHeader('Location', location);
  res.end();
}

function sendHtml(res, status, html) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(html);
}

function layout({ title, user, body, errorMessage = '' }) {
  const nav = user
    ? `<nav class="nav">
         <a href="/">Shop</a>
         <a href="/checkout">Checkout</a>
         <a href="/orders">Orders</a>
         <span class="user">Signed in as <strong>${escapeHtml(user)}</strong></span>
         <form method="post" action="/logout" class="inline">
           <button type="submit" class="link-btn">Sign out</button>
         </form>
       </nav>`
    : '';

  const errorBanner = errorMessage
    ? `<div class="alert" role="alert">${escapeHtml(errorMessage)}</div>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — Mug Shop</title>
  <style>
    :root {
      --bg: #f6f4f0;
      --surface: #ffffff;
      --text: #1c1917;
      --muted: #57534e;
      --border: #e7e5e4;
      --accent: #7c2d12;
      --accent-hover: #6c2710;
      --danger-bg: #fef2f2;
      --danger-border: #fecaca;
      --danger-text: #991b1b;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .container {
      max-width: 720px;
      margin: 0 auto;
      padding: 24px 16px 64px;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 24px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--border);
    }
    .brand {
      font-weight: 700;
      font-size: 1.15rem;
      color: var(--text);
      text-decoration: none;
    }
    .nav {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 14px;
      font-size: 0.95rem;
    }
    .nav a {
      color: var(--text);
      text-decoration: none;
      font-weight: 500;
    }
    .nav a:hover { text-decoration: underline; }
    .user { color: var(--muted); font-size: 0.875rem; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 24px;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
    }
    h1 { margin: 0 0 8px; font-size: 1.5rem; }
    p.muted { color: var(--muted); margin: 0 0 20px; }
    .field { margin-bottom: 16px; }
    label { display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 6px; }
    input[type="text"],
    input[type="password"],
    input[type="number"] {
      width: 100%;
      max-width: 360px;
      padding: 10px 12px;
      border: 1px solid #d6d3d1;
      border-radius: 8px;
      font-size: 1rem;
      background: #fff;
    }
    button[type="submit"].btn {
      background: var(--accent);
      color: #fff;
      border: 0;
      border-radius: 8px;
      padding: 10px 18px;
      font-size: 1rem;
      font-weight: 600;
      cursor: pointer;
    }
    button[type="submit"].btn:hover { background: var(--accent-hover); }
    .inline { display: inline; }
    .link-btn {
      background: none;
      border: 0;
      padding: 0;
      color: var(--accent);
      font-weight: 600;
      cursor: pointer;
      text-decoration: underline;
      font-size: 0.9rem;
    }
    .alert {
      background: var(--danger-bg);
      border: 1px solid var(--danger-border);
      color: var(--danger-text);
      padding: 12px 14px;
      border-radius: 8px;
      margin-bottom: 16px;
      font-size: 0.95rem;
    }
    .price { font-size: 1.25rem; font-weight: 700; color: var(--accent); }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 12px;
    }
    th, td {
      text-align: left;
      padding: 12px 8px;
      border-bottom: 1px solid var(--border);
    }
    th { font-size: 0.85rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .summary-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 16px 0;
      border-top: 1px solid var(--border);
      margin-top: 12px;
      font-size: 1.1rem;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 140px 1fr;
      gap: 10px 16px;
      margin: 16px 0 8px;
    }
    .meta-label { color: var(--muted); font-weight: 600; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <a class="brand" href="/">Mug Shop</a>
      ${nav}
    </header>
    ${errorBanner}
    <main class="card">
      ${body}
    </main>
  </div>
</body>
</html>`;
}

function renderLoginPage(errorMessage = '') {
  return layout({
    title: 'Sign in',
    user: null,
    errorMessage,
    body: `
      <h1>Sign in</h1>
      <p class="muted">Use your account credentials to access the shop.</p>
      <form method="post" action="/login">
        <div class="field">
          <label for="username">Username</label>
          <input id="username" name="username" type="text" data-testid="username" autocomplete="username" required />
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input id="password" name="password" type="password" data-testid="password" autocomplete="current-password" required />
        </div>
        <button type="submit" class="btn" data-testid="login-button">Sign in</button>
      </form>
    `,
  });
}

function renderShopPage(username) {
  const cart = carts.get(username) ?? { quantity: 0 };
  return layout({
    title: 'Shop',
    user: username,
    body: `
      <h1>${escapeHtml(PRODUCT.name)}</h1>
      <p class="muted">Ceramic 12 oz mug. Simple, sturdy, ready for your desk.</p>
      <p class="price">${formatCents(PRODUCT.priceCents)}</p>
      ${cart.quantity > 0 ? `<p class="muted">Currently in your cart: ${cart.quantity}</p>` : ''}
      <form method="post" action="/cart">
        <div class="field">
          <label for="quantity">Quantity</label>
          <input
            id="quantity"
            name="quantity"
            type="number"
            min="1"
            step="1"
            value="1"
            data-testid="quantity"
            required
          />
        </div>
        <button type="submit" class="btn" data-testid="add-to-cart">Add to cart</button>
      </form>
    `,
  });
}

function renderCheckoutPage(username, errorMessage = '', formValues = {}) {
  const cart = carts.get(username) ?? { quantity: 0 };
  if (cart.quantity <= 0) {
    return layout({
      title: 'Checkout',
      user: username,
      errorMessage,
      body: `
        <h1>Checkout</h1>
        <p class="muted">Your cart is empty. Add a Coffee Mug to continue.</p>
        <p><a href="/">Back to shop</a></p>
      `,
    });
  }

  const totalCents = cart.quantity * PRODUCT.priceCents;
  return layout({
    title: 'Checkout',
    user: username,
    errorMessage,
    body: `
      <h1>Checkout</h1>
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Quantity</th>
            <th>Price</th>
            <th>Subtotal</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>${escapeHtml(PRODUCT.name)}</td>
            <td>${cart.quantity}</td>
            <td>${formatCents(PRODUCT.priceCents)}</td>
            <td>${formatCents(totalCents)}</td>
          </tr>
        </tbody>
      </table>
      <div class="summary-row">
        <strong>Total</strong>
        <strong data-testid="cart-total">${formatCents(totalCents)}</strong>
      </div>
      <form method="post" action="/checkout">
        <div class="field">
          <label for="name">Full name</label>
          <input
            id="name"
            name="name"
            type="text"
            data-testid="name"
            value="${escapeHtml(formValues.name ?? '')}"
            required
          />
        </div>
        <div class="field">
          <label for="address">Shipping address</label>
          <input
            id="address"
            name="address"
            type="text"
            data-testid="address"
            value="${escapeHtml(formValues.address ?? '')}"
            required
          />
        </div>
        <button type="submit" class="btn" data-testid="pay-button">Pay now</button>
      </form>
    `,
  });
}

function renderOrderPage(username, order) {
  return layout({
    title: `Order ${order.id}`,
    user: username,
    body: `
      <h1>Order confirmation</h1>
      <p class="muted">Payment received. Your order is in.</p>
      <div class="meta-grid">
        <div class="meta-label">Order ID</div>
        <div data-testid="order-id">${escapeHtml(order.id)}</div>
        <div class="meta-label">Name</div>
        <div data-testid="order-name">${escapeHtml(order.name)}</div>
        <div class="meta-label">Address</div>
        <div data-testid="order-address">${escapeHtml(order.address)}</div>
        <div class="meta-label">Item</div>
        <div>${escapeHtml(PRODUCT.name)} × ${order.quantity}</div>
        <div class="meta-label">Total</div>
        <div data-testid="order-total">${formatCents(order.totalCents)}</div>
      </div>
      <p><a href="/orders">View all orders</a></p>
    `,
  });
}

function renderOrdersListPage(username) {
  const userOrders = Array.from((ordersByUser.get(username) ?? new Map()).values()).reverse();
  const rows = userOrders
    .map(
      (order) => `
        <tr data-testid="order-row">
          <td><a href="/orders/${encodeURIComponent(order.id)}">${escapeHtml(order.id)}</a></td>
          <td>${escapeHtml(order.name)}</td>
          <td>${order.quantity}</td>
          <td data-testid="order-total">${formatCents(order.totalCents)}</td>
        </tr>
      `
    )
    .join('');

  const body =
    userOrders.length === 0
      ? `
        <h1>Your orders</h1>
        <p class="muted">You have not placed any orders yet.</p>
        <p><a href="/">Go to shop</a></p>
      `
      : `
        <h1>Your orders</h1>
        <table>
          <thead>
            <tr>
              <th>Order</th>
              <th>Recipient</th>
              <th>Items</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
          </tbody>
        </table>
      `;

  return layout({ title: 'Orders', user: username, body });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const server = http.createServer(async (req, res) => {
  try {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const pathname = url.pathname;

    if (pathname === '/login') {
      if (method === 'GET') {
        const session = getSession(req);
        if (session) return redirect(res, '/');
        return sendHtml(res, 200, renderLoginPage());
      }
      if (method === 'POST') {
        const body = await readFormBody(req);
        const username = String(body.username ?? '').trim();
        const password = String(body.password ?? '');
        const user = users.get(username);
        if (!verifyPassword(user, password)) {
          return sendHtml(res, 401, renderLoginPage('Invalid username or password.'));
        }
        const sid = createSession(username);
        setSessionCookie(res, sid);
        return redirect(res, '/');
      }
      return sendHtml(res, 405, 'Method Not Allowed');
    }

    if (pathname === '/logout' && method === 'POST') {
      destroySession(req, res);
      return redirect(res, '/login');
    }

    const session = getSession(req);
    if (!session) {
      return redirect(res, '/login');
    }
    const username = session.username;

    if (pathname === '/' && method === 'GET') {
      return sendHtml(res, 200, renderShopPage(username));
    }

    if (pathname === '/cart' && method === 'POST') {
      const body = await readFormBody(req);
      const qty = Number.parseInt(String(body.quantity ?? '1'), 10);
      if (!Number.isFinite(qty) || qty < 1) {
        return sendHtml(res, 400, layout({
          title: 'Shop',
          user: username,
          errorMessage: 'Quantity must be at least 1.',
          body: renderShopPage(username),
        }));
      }
      const cart = carts.get(username) ?? { quantity: 0 };
      cart.quantity += qty;
      carts.set(username, cart);
      return redirect(res, '/checkout');
    }

    if (pathname === '/checkout') {
      if (method === 'GET') {
        return sendHtml(res, 200, renderCheckoutPage(username));
      }
      if (method === 'POST') {
        const cart = carts.get(username) ?? { quantity: 0 };
        if (cart.quantity <= 0) {
          return sendHtml(res, 400, renderCheckoutPage(username, 'Your cart is empty.'));
        }
        const body = await readFormBody(req);
        const name = String(body.name ?? '').trim();
        const address = String(body.address ?? '').trim();
        if (!name || !address) {
          return sendHtml(
            res,
            400,
            renderCheckoutPage(username, 'Please enter both your name and address.', { name, address })
          );
        }

        // Simulate payment provider latency; payments always succeed.
        await sleep(PAYMENT_DELAY_MS);

        const quantity = cart.quantity;
        const totalCents = quantity * PRODUCT.priceCents;
        const orderId = `ord_${nextOrderSeq++}`;
        const order = {
          id: orderId,
          username,
          name,
          address,
          quantity,
          totalCents,
          createdAt: new Date().toISOString(),
        };

        const userOrders = ordersByUser.get(username) ?? new Map();
        userOrders.set(orderId, order);
        ordersByUser.set(username, userOrders);

        cart.quantity = 0;
        carts.set(username, cart);

        return redirect(res, `/orders/${encodeURIComponent(orderId)}`);
      }
      return sendHtml(res, 405, 'Method Not Allowed');
    }

    if (pathname === '/orders' && method === 'GET') {
      return sendHtml(res, 200, renderOrdersListPage(username));
    }

    if (pathname.startsWith('/orders/') && method === 'GET') {
      const orderId = decodeURIComponentSafe(pathname.slice('/orders/'.length));
      const userOrders = ordersByUser.get(username);
      const order = userOrders?.get(orderId);
      if (!order) {
        return sendHtml(
          res,
          404,
          layout({
            title: 'Order not found',
            user: username,
            body: `<h1>Order not found</h1><p class="muted">No order with that ID exists for your account.</p><p><a href="/orders">Back to orders</a></p>`,
          })
        );
      }
      return sendHtml(res, 200, renderOrderPage(username, order));
    }

    return sendHtml(
      res,
      404,
      layout({
        title: 'Not found',
        user: username,
        body: `<h1>Not found</h1><p class="muted">The page you requested does not exist.</p><p><a href="/">Back to shop</a></p>`,
      })
    );
  } catch (err) {
    console.error('Request error:', err);
    if (!res.headersSent) {
      sendHtml(res, 500, 'Internal Server Error');
    }
  }
});

server.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
