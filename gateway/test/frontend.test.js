import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import jwt from 'jsonwebtoken';

let upstream;
let gateway;
let origin;
let healthStatus = 200;
const secret = 'isolated-frontend-test-secret';
const listen = server => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});
const close = server => new Promise(resolve => server.close(resolve));
before(async () => {
  upstream = createServer(async (req, res) => {
    const parts = [];
    for await (const part of req) parts.push(part);
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/health') { res.statusCode = healthStatus; res.end(JSON.stringify({ status: healthStatus === 200 ? 'ok' : 'error' })); return; }
    res.end(JSON.stringify({ path: req.url, method: req.method, body: Buffer.concat(parts).toString(), userId: req.headers['x-user-id'] }));
  });
  const upstreamPort = await listen(upstream);
  process.env.JWT_SECRET = secret;
  process.env.LAB_MODE = 'false';
  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${upstreamPort}`;
  process.env.PATIENT_SERVICE_URL = `http://127.0.0.1:${upstreamPort}`;
  for (const name of ['DOCTOR', 'APPOINTMENT', 'EMR', 'LAB', 'PHARMACY', 'BILLING', 'NOTIFICATION']) {
    process.env[`${name}_SERVICE_URL`] = `http://127.0.0.1:${upstreamPort}`;
  }
  const { default: app } = await import('../src/app.js');
  gateway = createServer(app);
  origin = `http://127.0.0.1:${await listen(gateway)}`;
});
after(async () => { if (gateway) await close(gateway); if (upstream) await close(upstream); });

test('gateway serves the workspace and assets without authentication or API quota usage', async () => {
  for (const [path, type] of [['/', 'text/html'], ['/app.js', 'javascript'], ['/styles.css', 'text/css'], ['/favicon.svg', 'image/svg+xml']]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-type').includes(type));
    assert.equal(response.headers.has('ratelimit-limit'), false);
    if (path === '/') {
      const html = await response.text();
      assert.match(html, /src="\/app.js"/);
      assert.match(html, /href="\/styles.css"/);
      assert.doesNotMatch(html, /\son\w+=/i);
      assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
    }
  }
});

test('static middleware preserves protected APIs and JSON 404 responses', async () => {
  assert.equal((await fetch(origin + '/api/patients')).status, 401);
  for (const path of ['/missing-resource', '/.env', '/package.json']) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 404);
    assert.equal((await response.json()).message, 'Route not found');
  }
  assert.equal((await fetch(origin + '/health')).status, 200);
});

test('same-origin login preserves its API prefix and JSON body through the proxy', async () => {
  const body = JSON.stringify({ email: 'student@example.com', password: 'example-password' });
  const response = await fetch(origin + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  assert.equal(response.status, 200);
  const echoed = await response.json();
  assert.equal(echoed.path, '/api/auth/login');
  assert.equal(echoed.method, 'POST');
  assert.equal(echoed.body, body);
});

test('authenticated API proxy retains queries and replaces spoofed identity headers', async () => {
  const token = jwt.sign({ id: 'student', role: 'admin', email: 'student@example.com' }, secret);
  const response = await fetch(origin + '/api/patients?page=2&limit=5', { headers: { Authorization: `Bearer ${token}`, 'x-user-id': 'spoofed' } });
  assert.equal(response.status, 200);
  const echoed = await response.json();
  assert.match(echoed.path, /^\/api\/patients\/?\?page=2&limit=5$/);
  assert.equal(echoed.userId, 'student');
});

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
function frontend() {
  const root = { innerHTML: '' };
  const node = () => ({ innerHTML: '', textContent: '', className: '', classList: { remove() {} }, setAttribute() {} });
  const nodes = { '#content': node(), '#breadcrumb': node(), '#sidebar': node(), '.mobile-menu': node(), '#dashboard-data': node(), '#list-body': node(), '#service-status': node() };
  const context = vm.createContext({
    document: {
      querySelector: selector => selector === '#app' ? root : selector === '#content' && !root.innerHTML.includes('id="content"') ? null : nodes[selector] || null,
      querySelectorAll: () => [], addEventListener() {},
    },
    window: { addEventListener() {} },
    sessionStorage: { getItem: () => null },
    location: { hash: '' }, URLSearchParams, Intl, setTimeout, clearTimeout, AbortController,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: { labMode: false } }) }),
  });
  vm.runInContext(source, context, { filename: 'app.js' });
  return { root, nodes, evaluate: code => vm.runInContext(code, context), context };
}

test('browser opens the homepage signed out without requesting protected data', () => {
  const { root, nodes, evaluate } = frontend();
  assert.match(root.innerHTML, /HOSPITAL WORKSPACE/);
  assert.doesNotMatch(root.innerHTML, /id="auth-form"/);
  assert.match(nodes['#content'].innerHTML, /Good (morning|afternoon|evening), there/);
  assert.match(nodes['#dashboard-data'].innerHTML, /Sign in to view live data/);
  assert.equal(evaluate('state.session'), null);
});

test('guest navigation offers sign-in and authentication retains a homepage link', () => {
  const { root, nodes, evaluate } = frontend();
  evaluate("location.hash = '#patients'; route();");
  assert.match(nodes['#content'].innerHTML, /Sign in to view and manage patients/);
  evaluate('renderAuth()');
  assert.match(root.innerHTML, /id="auth-form"/);
  assert.match(root.innerHTML, /Back to homepage/);
});

test('API-provided markup is escaped in records', () => {
  const { evaluate } = frontend();
  assert.equal(evaluate(`esc('<img src=x onerror="alert(1)">')`), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  assert.equal(evaluate(`details({notes:'<script>alert(1)</script>'}).includes('<script>')`), false);
});

test('lab bootstrap opens the full administrator workspace without a login token', async () => {
  const { root, evaluate } = frontend();
  evaluate(`api = async () => ({ data: { labMode: true, user: { firstName: 'Student', lastName: 'Workspace', role: 'admin' } } });`);
  await evaluate('initializeWorkspace()');
  assert.equal(evaluate('state.session.labMode'), true);
  assert.equal(evaluate('can(["admin"])'), true);
  assert.match(root.innerHTML, /Student lab/);
  assert.doesNotMatch(root.innerHTML, /data-action="auth-login"|data-action="account"|data-action="logout"/);
});

test('lab mode forwards a signed administrator identity without client credentials', async () => {
  process.env.LAB_MODE = 'true';
  const { default: labApp } = await import('../src/app.js?lab-test');
  process.env.LAB_MODE = 'false';
  const server = createServer(labApp);
  const labOrigin = `http://127.0.0.1:${await listen(server)}`;
  try {
    const config = await fetch(labOrigin + '/api/workspace');
    assert.match(config.headers.get('cache-control'), /no-store/);
    const { data } = await config.json();
    assert.equal(data.labMode, true);
    assert.equal(data.user.role, 'admin');
    const response = await fetch(labOrigin + '/api/patients', { headers: { 'x-user-id': 'spoofed' } });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).userId, data.user._id);
    const normal = await fetch(origin + '/api/workspace');
    assert.equal((await normal.json()).data.labMode, false);
    assert.equal((await fetch(origin + '/api/patients')).status, 401);
  } finally { await close(server); }
});

const schemas = {
  patients: ['patient', 'patient', 'createPatientSchema'],
  doctors: ['doctor', 'doctor', 'createDoctorSchema'],
  appointments: ['appointment', 'appointment', 'bookAppointmentSchema'],
  emr: ['emr', 'emr', 'createRecordSchema'],
  lab: ['lab', 'lab', 'createOrderSchema'],
  tests: ['lab', 'lab', 'createTestSchema'],
  pharmacy: ['pharmacy', 'pharmacy', 'createDrugSchema'],
  dispenses: ['pharmacy', 'pharmacy', 'dispenseSchema'],
  billing: ['billing', 'billing', 'createInvoiceSchema'],
  notifications: ['notification', 'notification', 'sendNotificationSchema'],
};
for (const [view, [service, validator, schemaName]] of Object.entries(schemas)) {
  test(`${view} form serializes a payload accepted by its existing backend validator`, async () => {
    const { evaluate, context } = frontend();
    context.viewUnderTest = view;
    const payload = evaluate(`(() => {
      const value = f => f.value ?? (f.type === 'number' ? '2' : f.type === 'date' ? '2026-12-10' : f.type === 'time' ? '10:00' : f.type === 'email' ? 'student@example.com' : f.type === 'select' ? (Array.isArray(f.options[0]) ? f.options[0][0] : f.options[0]) : f.ref ? '507f1f77bcf86cd799439011' : 'Sample value');
      const parent = fields => ({ querySelector(selector) {
        const name = selector.split('"')[1];
        const f = fields.find(item => item.name === name);
        if (f.type === 'repeater') return { querySelectorAll: () => [parent(f.fields)] };
        if (f.type === 'group') return parent(f.fields);
        return { value: String(value(f)) };
      }});
      return serialize(configs[viewUnderTest].fields, parent(configs[viewUnderTest].fields));
    })()`);
    const validators = await import(fileURLToPath(new URL(`../../services/${service}-service/src/validators/${validator}Validator.js`, import.meta.url)));
    const { error } = validators[schemaName].validate(JSON.parse(JSON.stringify(payload)));
    assert.equal(error, undefined, error?.message);
  });
}

test('service status checks all nine services and excludes the unimplemented admin service', async () => {
  const token = jwt.sign({ id: 'student', role: 'admin' }, secret);
  const response = await fetch(origin + '/api/services', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.services.length, 9);
  assert.ok(data.services.every(service => service.status === 'online'));
  assert.equal(data.services.some(service => service.id === 'admin'), false);
  assert.equal((await fetch(origin + '/api/services')).status, 401);
});

test('service status reports failures as offline rather than healthy', async () => {
  const token = jwt.sign({ id: 'student', role: 'admin' }, secret);
  healthStatus = 503;
  try {
    const response = await fetch(origin + '/api/services', { headers: { Authorization: `Bearer ${token}` } });
    const { data } = await response.json();
    assert.equal(data.services.length, 9);
    assert.ok(data.services.every(service => service.status === 'offline'));
  } finally { healthStatus = 200; }
});

test('every business-service route is reachable through a frontend list, detail, form or action', async () => {
  const { evaluate, context } = frontend();
  const calls = new Set();
  const add = (method, path) => calls.add(`${method} ${path.replace(/\/$/, '')}`);
  evaluate(`state.session = { user: { role: 'admin' }, labMode: true }; openDialog = () => {}; formDialog = (title, fields, endpoint, method = 'POST', initial = {}) => { state.form = { title, fields, endpoint, method, initial }; };`);
  const views = evaluate('Object.keys(configs)');
  const rowActions = {
    patients: ['edit', 'delete'], doctors: ['edit', 'delete', 'availability'],
    appointments: ['reschedule', 'cancel', 'status'], emr: ['edit', 'prescription', 'lab-order'],
    lab: ['collect', 'result', 'cancel'], tests: ['edit'], pharmacy: ['edit', 'restock'],
    billing: ['payment', 'cancel'], notifications: ['read', 'retry'], dispenses: [],
  };
  for (const view of views) {
    context.coverageView = view;
    const endpoint = evaluate('configs[coverageView].endpoint');
    add('GET', endpoint);
    add('POST', endpoint);
    if (!['tests', 'dispenses'].includes(view)) add('GET', endpoint + '/:id');
    evaluate(`state.view = coverageView; state.rows = [{ _id: ':id', date: '2026-12-10', availability: [{ day:'monday',startTime:'09:00',endTime:'17:00' }] }];`);
    for (const action of rowActions[view]) {
      context.coverageAction = action;
      assert.match(evaluate('rowActions(state.rows[0], 0)'), new RegExp(`data-action="${action}"`));
      evaluate('openAction(coverageAction, 0)');
      const form = evaluate('state.form');
      add(form.method, form.endpoint.replace('%3Aid', ':id'));
      if (action === 'availability') assert.equal(form.initial.availability[0].day, 'monday');
    }
  }
  context.recordCoverageCall = path => add('GET', path.split('?')[0]);
  evaluate(`api = async path => { recordCoverageCall(path); return { data: {} }; }; state.view = 'emr'; state.filters = { history: 'yes', patientId: ':patientId' };`);
  await evaluate('renderList()');
  // URL encoding is expected for the patient reference.
  if (calls.delete('GET /emr/patient/%3ApatientId')) add('GET', '/emr/patient/:patientId');
  evaluate(`state.view = 'pharmacy'; state.filters = { lowStock: 'yes' };`);
  await evaluate('renderList()');
  const prefixes = { patient: '/patients', doctor: '/doctors', appointment: '/appointments', emr: '/emr', lab: '/lab', pharmacy: '/pharmacy', billing: '/billing', notification: '/notifications' };
  const missing = [];
  let count = 0;
  for (const [service, prefix] of Object.entries(prefixes)) {
    const routes = await readFile(new URL(`../../services/${service}-service/src/routes/${service}Routes.js`, import.meta.url), 'utf8');
    for (const match of routes.matchAll(/router\.(get|post|put|delete)\('([^']+)'/g)) {
      const key = `${match[1].toUpperCase()} ${(prefix + (match[2] === '/' ? '' : match[2]))}`;
      count++;
      if (!calls.has(key)) missing.push(key);
    }
  }
  assert.equal(count, 51);
  assert.deepEqual(missing, []);
});

test('all ten data views render backend records, filters, and their available actions', async () => {
  const { nodes, context, evaluate } = frontend();
  evaluate(`state.session = { user: { role: 'admin' }, labMode: true }; api = async () => ({total: 1, data: { [configs[state.view].key]: [{_id:'record', firstName:'Alice', lastName:'Demo', name:'Demo medication', patientName:'Alice Demo', date:'2026-12-10', status:'scheduled'}] }});`);
  for (const view of evaluate('Object.keys(configs)')) {
    context.coverageView = view;
    evaluate('state.view = coverageView; state.filters = {};');
    await evaluate('renderList()');
    assert.match(nodes['#list-body'].innerHTML, /data-action="view"/, view);
    assert.match(nodes['#content'].innerHTML, /data-action="create"/, view);
  }
});
