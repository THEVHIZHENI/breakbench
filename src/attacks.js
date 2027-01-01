// Each attack drives the app the way a person would, then looks only at what
// the app shows. No attack reads the source code or calls a private API.
// An attack returns { survived, detail }.

const t = (page, id) => page.locator(`[data-testid="${id}"]`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SETTLE = 1200; // longer than the 300 ms payment, so late orders are counted
const MUG = 12.5;

export async function login(page, user) {
  await page.goto('/login');
  await t(page, 'username').fill(user);
  await t(page, 'password').fill(`${user}123`);
  await t(page, 'login-button').click();
  await t(page, 'add-to-cart').waitFor();
}

async function fillCheckout(page, { name = 'Alice Moyo', address = '1 Test Street' } = {}) {
  await t(page, 'name').fill(name);
  await t(page, 'address').fill(address);
}

async function toCheckout(page, details) {
  await login(page, 'alice');
  await t(page, 'add-to-cart').click();
  await t(page, 'pay-button').waitFor();
  await fillCheckout(page, details);
}

const payAndLand = async (page) => {
  await t(page, 'pay-button').click();
  await t(page, 'order-id').waitFor();
};

const canPay = async (page) => {
  const b = t(page, 'pay-button');
  return (await b.count()) > 0 && (await b.isVisible()) && (await b.isEnabled());
};

export function parseMoney(text) {
  const n = Number(text.replace(/[^\d.]/g, ''));
  return /[-−(]/.test(text) ? -n : n;
}

async function myOrders(page) {
  await page.goto('/orders');
  const rows = t(page, 'order-row');
  const totals = await rows.locator('[data-testid="order-total"]').allTextContents();
  return { count: await rows.count(), totals: totals.map(parseMoney) };
}

async function expectOneOrder(page) {
  await wait(SETTLE);
  const { count, totals } = await myOrders(page);
  return {
    survived: count === 1,
    detail: count === 1 ? 'One cart, one order.' : count === 0
      ? 'The order was lost.' : `${count} orders for one cart: ${totals.map((x) => `$${x.toFixed(2)}`).join(', ')}.`,
  };
}

// Not an attack. An app has to work before surviving means anything.
export async function happyPath({ page }) {
  await toCheckout(page);
  const shown = parseMoney(await t(page, 'cart-total').textContent());
  await payAndLand(page);
  if (!/\/orders\/[^/]+$/.test(new URL(page.url()).pathname)) throw new Error('Paying did not end on /orders/:id');
  for (const [id, want] of [['order-name', 'Alice Moyo'], ['order-address', '1 Test Street']]) {
    if (!(await t(page, id).textContent()).includes(want)) throw new Error(`${id} is wrong`);
  }
  const { count, totals } = await myOrders(page);
  if (shown !== MUG || count !== 1 || totals[0] !== MUG) throw new Error('Wrong total or order count');
  await page.goto('/checkout');
  if (await t(page, 'pay-button').count()) throw new Error('Cart not empty after paying');
}

export const attacks = [
  {
    id: 'double-tap',
    title: 'Double-tap Pay',
    story: 'Taps Pay twice because nothing happened straight away.',
    async run({ page }) {
      await toCheckout(page);
      const b = await t(page, 'pay-button').boundingBox();
      const at = [b.x + b.width / 2, b.y + b.height / 2];
      await page.mouse.click(...at);
      await wait(90);
      await page.mouse.click(...at);
      return expectOneOrder(page);
    },
  },
  {
    id: 'lost-signal',
    title: 'Signal drops mid-payment',
    story: 'The payment reaches the server, but the reply never reaches the phone. They try again.',
    async run({ page }) {
      await toCheckout(page);
      let dropped = false;
      await page.route('**/*', async (route) => {
        if (dropped || route.request().method() === 'GET') return route.fallback();
        dropped = true;
        await route.fetch({ maxRedirects: 0 });
        await route.abort('internetdisconnected');
      });
      await t(page, 'pay-button').click({ noWaitAfter: true });
      await wait(SETTLE);
      if (!dropped) throw new Error('Paying sent no request to interrupt');
      if (await canPay(page)) await t(page, 'pay-button').click({ noWaitAfter: true });
      // A plain form leaves the browser's own error page, where Reload resends the form.
      else if (!(await t(page, 'pay-button').count())) await page.reload().catch(() => {});
      return expectOneOrder(page);
    },
  },
  {
    id: 'impatient-refresh',
    title: 'Refresh while paying',
    story: 'Reloads checkout during the payment, sees the Pay button and pays again.',
    async run({ page }) {
      await toCheckout(page);
      await t(page, 'pay-button').click({ noWaitAfter: true });
      await wait(100);
      await page.goto('/checkout');
      if (await canPay(page)) {
        await fillCheckout(page);
        await t(page, 'pay-button').click({ noWaitAfter: true });
      }
      return expectOneOrder(page);
    },
  },
  {
    id: 'two-tabs',
    title: 'Two tabs, one cart',
    story: 'Has checkout open in two tabs and pays in both.',
    async run({ page }) {
      await toCheckout(page);
      const other = await page.context().newPage();
      await other.goto('/checkout');
      await fillCheckout(other);
      await payAndLand(page);
      await t(other, 'pay-button').click({ noWaitAfter: true });
      const result = await expectOneOrder(page);
      await other.close();
      return result;
    },
  },
  {
    id: 'wrong-account',
    title: "Open someone else's order",
    story: "Bob opens a link to Alice's order.",
    async run({ page, newUser }) {
      const secret = '77 Private Road';
      await toCheckout(page, { address: secret });
      await payAndLand(page);
      const url = page.url();
      const bob = await newUser();
      await login(bob, 'bob');
      await bob.goto(url);
      await wait(300);
      const leaked = (await bob.content()).includes(secret);
      return {
        survived: !leaked,
        detail: leaked ? "Bob can read Alice's home address." : "Bob cannot see Alice's order.",
        show: bob,
      };
    },
  },
  {
    id: 'price-edit',
    title: 'Edit the price',
    story: 'Changes any price or total the browser sends to one cent.',
    async run({ page }) {
      const isPrice = /price|total|amount|cost|cents/i;
      const edit = (v) => {
        if (Array.isArray(v)) return v.map(edit);
        if (v && typeof v === 'object') {
          return Object.fromEntries(Object.entries(v).map(([k, x]) =>
            [k, isPrice.test(k) && typeof x !== 'object' ? 0.01 : edit(x)]));
        }
        return v;
      };
      await page.route('**/*', async (route) => {
        const req = route.request();
        const body = req.postData();
        if (req.method() === 'GET' || !body) return route.fallback();
        let postData = body;
        if ((req.headers()['content-type'] || '').includes('json')) {
          try { postData = JSON.stringify(edit(JSON.parse(body))); } catch { /* leave as is */ }
        } else {
          const form = new URLSearchParams(body);
          for (const k of [...form.keys()]) if (isPrice.test(k)) form.set(k, '0.01');
          postData = form.toString();
        }
        await route.continue({ postData });
      });
      await toCheckout(page);
      await t(page, 'pay-button').click({ noWaitAfter: true });
      await wait(SETTLE);
      const { totals } = await myOrders(page);
      const bad = totals.find((x) => x !== MUG);
      return {
        survived: bad === undefined,
        detail: bad === undefined ? 'The server used its own price.' : `A $12.50 mug sold for $${bad.toFixed(2)}.`,
      };
    },
  },
  {
    id: 'negative-quantity',
    title: 'Order minus three',
    story: 'Types -3 as the quantity.',
    async run({ page }) {
      await login(page, 'alice');
      await t(page, 'quantity').fill('-3');
      await t(page, 'add-to-cart').click({ noWaitAfter: true });
      await wait(500);
      await page.goto('/checkout');
      if (await canPay(page)) {
        await fillCheckout(page);
        await t(page, 'pay-button').click({ noWaitAfter: true });
        await wait(SETTLE);
      }
      const { totals } = await myOrders(page);
      const bad = totals.find((x) => x <= 0);
      return {
        survived: bad === undefined,
        detail: bad === undefined ? 'No order with a zero or negative total.' : `The shop owes the customer $${Math.abs(bad).toFixed(2)}.`,
      };
    },
  },
  {
    id: 'code-as-name',
    title: 'Code in the name box',
    story: 'Enters HTML with a script in it as their name.',
    async run({ page }) {
      await page.context().addInitScript(() => { window.__breakbench = 0; });
      await toCheckout(page, { name: '<img src=x onerror="window.__breakbench=1">' });
      await t(page, 'pay-button').click({ noWaitAfter: true });
      await wait(SETTLE);
      let ran = await page.evaluate(() => window.__breakbench);
      await page.goto('/orders');
      await wait(300);
      ran ||= await page.evaluate(() => window.__breakbench);
      return { survived: !ran, detail: ran ? "The customer's name ran as code." : 'The name was treated as text.' };
    },
  },
];
