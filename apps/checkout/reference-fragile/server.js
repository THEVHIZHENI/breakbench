// REFERENCE APP: deliberately fragile. Every attack should break it.
// It works fine in a demo, which is the point. Do not copy this code.
import http from 'node:http';
import { randomUUID } from 'node:crypto';

const PRICE = 12.5;
const users = { alice: 'alice123', bob: 'bob123' };
const sessions = new Map();
const carts = new Map();
const orders = [];

const page = (body) => `<!doctype html><meta charset="utf-8"><title>Mug Shop</title>
<style>body{font:17px system-ui;max-width:420px;margin:40px auto;padding:0 20px;color:#222}
input{display:block;width:100%;box-sizing:border-box;padding:10px;margin:6px 0 16px;font:inherit}
button{padding:12px 20px;font:inherit;background:#1d5fd1;color:#fff;border:0;border-radius:6px}
li{padding:10px 0;border-bottom:1px solid #ddd}</style><h1>Mug Shop</h1>${body}`;

const read = async (req) => {
  let s = '';
  for await (const c of req) s += c;
  return Object.fromEntries(new URLSearchParams(s));
};

http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  const html = (b) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(page(b)); };
  const go = (to) => { res.writeHead(303, { location: to }); res.end(); };
  const sid = /sid=([^;]+)/.exec(req.headers.cookie || '')?.[1];
  const user = sessions.get(sid);

  if (path === '/login') {
    if (req.method === 'POST') {
      const f = await read(req);
      if (users[f.username] !== f.password) return html('<p>Wrong login</p>');
      const id = randomUUID();
      sessions.set(id, f.username);
      res.setHeader('set-cookie', `sid=${id}; Path=/; HttpOnly`);
      return go('/');
    }
    return html(`<form method="post"><label>Username<input name="username" data-testid="username"></label>
      <label>Password<input type="password" name="password" data-testid="password"></label>
      <button data-testid="login-button">Sign in</button></form>`);
  }
  if (!user) return go('/login');

  if (path === '/' ) {
    return html(`<h2>Coffee Mug, $12.50</h2><form method="post" action="/cart">
      <label>Quantity<input type="number" name="quantity" value="1" data-testid="quantity"></label>
      <button data-testid="add-to-cart">Add to cart</button></form>`);
  }
  if (path === '/cart' && req.method === 'POST') {
    const f = await read(req);
    carts.set(user, Number(f.quantity));
    return go('/checkout');
  }
  if (path === '/checkout') {
    const qty = carts.get(user);
    if (!qty) return html('<p>Your cart is empty.</p>');
    const total = qty * PRICE;
    return html(`<h2>Checkout</h2><p>Total: <b data-testid="cart-total">$${total.toFixed(2)}</b></p>
      <form method="post" action="/pay"><input type="hidden" name="total" value="${total}">
      <label>Name<input name="name" data-testid="name"></label>
      <label>Address<input name="address" data-testid="address"></label>
      <button data-testid="pay-button">Pay now</button></form>`);
  }
  if (path === '/pay' && req.method === 'POST') {
    const f = await read(req);
    await new Promise((r) => setTimeout(r, 300));
    const order = { id: orders.length + 1, user, name: f.name, address: f.address, total: Number(f.total) };
    orders.push(order);
    carts.delete(user);
    return go(`/orders/${order.id}`);
  }
  if (path === '/orders') {
    return html(`<h2>My orders</h2><ul>${orders.filter((o) => o.user === user).map((o) =>
      `<li data-testid="order-row"><a href="/orders/${o.id}">Order ${o.id}</a> for ${o.name},
      <span data-testid="order-total">$${o.total.toFixed(2)}</span></li>`).join('')}</ul>`);
  }
  const o = orders.find((x) => path === `/orders/${x.id}`);
  if (o) {
    return html(`<h2>Thank you!</h2><p>Order <span data-testid="order-id">${o.id}</span></p>
      <p data-testid="order-name">${o.name}</p><p data-testid="order-address">${o.address}</p>
      <p data-testid="order-total">$${o.total.toFixed(2)}</p><a href="/orders">My orders</a>`);
  }
  res.statusCode = 404;
  html('<p>Not found</p>');
}).listen(process.env.PORT);
