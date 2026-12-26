import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import jwt from "jsonwebtoken";

let server;
let origin;
const secret = "isolated-frontend-test-secret";
const listen = (server) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
const close = (server) => new Promise((resolve) => server.close(resolve));
before(async () => {
  process.env.JWT_SECRET = secret;
  process.env.LAB_MODE = "false";
  const { default: app } = await import("../src/app.js");
  server = createServer(app);
  origin = `http://127.0.0.1:${await listen(server)}`;
});
after(async () => {
  if (server) await close(server);
});
test("app serves the workspace and assets without authentication or API quota usage", async () => {
  for (const [path, type] of [
    ["/", "text/html"],
    ["/app.js", "javascript"],
    ["/styles.css", "text/css"],
    ["/favicon.svg", "image/svg+xml"],
  ]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get("content-type").includes(type));
    assert.equal(response.headers.has("ratelimit-limit"), false);
    if (path === "/") {
      const html = await response.text();
      assert.match(html, /src="\/app.js"/);
      assert.match(html, /href="\/styles.css"/);
      assert.doesNotMatch(html, /\son\w+=/i);
      assert.match(
        response.headers.get("content-security-policy"),
        /script-src 'self'/,
      );
    }
  }
});

test("static middleware preserves protected APIs and JSON 404 responses", async () => {
  assert.equal((await fetch(origin + "/api/patients")).status, 401);
  for (const path of ["/missing-resource", "/.env", "/package.json"]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 404);
    assert.equal((await response.json()).message, "Route not found");
  }
  assert.equal((await fetch(origin + "/health")).status, 200);
});

test("request bodies are parsed and validated before reaching a module", async () => {
  const token = jwt.sign(
    { id: "student", role: "admin", email: "student@example.com" },
    secret,
  );
  const response = await fetch(origin + "/api/patients", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({}),
  });
  assert.equal(response.status, 400);
  const forbidden = jwt.sign({ id: "student", role: "patient" }, secret);
  const denied = await fetch(origin + "/api/patients", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${forbidden}`,
    },
    body: JSON.stringify({}),
  });
  assert.equal(denied.status, 403);
});

const source = (await readFile(new URL("../public/workspace.js", import.meta.url), "utf8")) + "\n" + (await readFile(new URL("../public/app.js", import.meta.url), "utf8"));
function frontend() {
  const root = { innerHTML: "" };
  const node = () => ({
    innerHTML: "",
    textContent: "",
    className: "",
    classList: { remove() {} },
    setAttribute() {},
  });
  const nodes = {
    "#content": node(),
    "#breadcrumb": node(),
    "#sidebar": node(),
    ".mobile-menu": node(),
    "#dashboard-data": node(),
    "#list-body": node(),
    "#service-status": node(),
  };
  const context = vm.createContext({
    document: {
      querySelector: (selector) =>
        selector === "#app"
          ? root
          : selector === "#content" && !root.innerHTML.includes('id="content"')
            ? null
            : nodes[selector] || null,
      querySelectorAll: () => [],
      addEventListener() {},
    },
    window: { addEventListener() {} },
    sessionStorage: { getItem: () => null },
    location: { hash: "" },
    URLSearchParams,
    Intl,
    setTimeout,
    clearTimeout,
    AbortController,
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: { labMode: false } }),
    }),
  });
  vm.runInContext(source, context, { filename: "app.js" });
  return {
    root,
    nodes,
    evaluate: (code) => vm.runInContext(code, context),
    context,
  };
}

test("browser opens the homepage signed out without requesting protected data", () => {
  const { root, nodes, evaluate } = frontend();
  assert.match(root.innerHTML, /Hospital workspace/);
  assert.doesNotMatch(root.innerHTML, /id="auth-form"/);
  assert.match(
    nodes["#content"].innerHTML,
    /Good (morning|afternoon|evening), there/,
  );
  assert.match(nodes["#dashboard-data"].innerHTML, /Sign in to view live data/);
  assert.equal(evaluate("state.session"), null);
});

test("guest navigation offers sign-in and authentication retains a homepage link", () => {
  const { root, nodes, evaluate } = frontend();
  evaluate("location.hash = '#patients'; route();");
  assert.match(
    nodes["#content"].innerHTML,
    /Sign in to view and manage patients/,
  );
  evaluate("renderAuth()");
  assert.match(root.innerHTML, /id="auth-form"/);
  assert.match(root.innerHTML, /Back to homepage/);
});

test("API-provided markup is escaped in records", () => {
  const { evaluate } = frontend();
  assert.equal(
    evaluate(`esc('<img src=x onerror="alert(1)">')`),
    "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;",
  );
  assert.equal(
    evaluate(
      `details({notes:'<script>alert(1)</script>'}).includes('<script>')`,
    ),
    false,
  );
});

test("lab bootstrap opens the full administrator workspace without a login token", async () => {
  const { root, evaluate } = frontend();
  evaluate(
    `api = async () => ({ data: { labMode: true, user: { firstName: 'Student', lastName: 'Workspace', role: 'admin' } } });`,
  );
  await evaluate("initializeWorkspace()");
  assert.equal(evaluate("state.session.labMode"), true);
  assert.equal(evaluate('can(["admin"])'), true);
  assert.match(root.innerHTML, /Student lab/);
  assert.doesNotMatch(
    root.innerHTML,
    /data-action="auth-login"|data-action="account"|data-action="logout"/,
  );
});

test("lab mode authenticates every API request as the administrator without client credentials", async () => {
  process.env.LAB_MODE = "true";
  const { default: labApp } = await import("../src/app.js?lab-test");
  process.env.LAB_MODE = "false";
  const labServer = createServer(labApp);
  const labOrigin = `http://127.0.0.1:${await listen(labServer)}`;
  try {
    const config = await fetch(labOrigin + "/api/workspace");
    assert.match(config.headers.get("cache-control"), /no-store/);
    const { data } = await config.json();
    assert.equal(data.labMode, true);
    assert.equal(data.user.role, "admin");
    // An admin-only create reaches validation (400) instead of failing authentication (401/403).
    const lab = await fetch(labOrigin + "/api/patients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(lab.status, 400);
    const normal = await fetch(origin + "/api/workspace");
    assert.equal((await normal.json()).data.labMode, false);
    assert.equal((await fetch(origin + "/api/patients")).status, 401);
  } finally {
    await close(labServer);
  }
});

const schemas = {
  patients: ["patients", "patient", "createPatientSchema"],
  doctors: ["doctors", "doctor", "createDoctorSchema"],
  appointments: ["appointments", "appointment", "bookAppointmentSchema"],
  emr: ["emr", "emr", "createRecordSchema"],
  lab: ["lab", "lab", "createOrderSchema"],
  tests: ["lab", "lab", "createTestSchema"],
  pharmacy: ["pharmacy", "pharmacy", "createDrugSchema"],
  dispenses: ["pharmacy", "pharmacy", "dispenseSchema"],
  billing: ["billing", "billing", "createInvoiceSchema"],
  notifications: ["notifications", "notification", "sendNotificationSchema"],
};
for (const [view, [service, validator, schemaName]] of Object.entries(
  schemas,
)) {
  test(`${view} form serializes a payload accepted by its existing backend validator`, async () => {
    const { evaluate, context } = frontend();
    context.viewUnderTest = view;
    const payload = evaluate(`(() => {
      const value = f => f.value ?? (f.name === 'recipient' ? 'student@example.com' : f.type === 'number' ? '2' : f.type === 'date' ? '2026-12-10' : f.type === 'time' ? '10:00' : f.type === 'email' ? 'student@example.com' : f.type === 'select' ? (Array.isArray(f.options[0]) ? f.options[0][0] : f.options[0]) : f.ref ? '507f1f77bcf86cd799439011' : 'Sample value');
      const parent = fields => ({ querySelector(selector) {
        const name = selector.split('"')[1];
        const f = fields.find(item => item.name === name);
        if (f.type === 'repeater') return { querySelectorAll: () => [parent(f.fields)] };
        if (f.type === 'group') return parent(f.fields);
        return { value: String(value(f)) };
      }});
      return serialize(configs[viewUnderTest].fields, parent(configs[viewUnderTest].fields));
    })()`);
    const validators = await import(
      new URL(`../src/modules/${service}/validators/${validator}Validator.js`, import.meta.url)
    );
    const { error } = validators[schemaName].validate(
      JSON.parse(JSON.stringify(payload)),
    );
    assert.equal(error, undefined, error?.message);
  });
}

test("service status lists all nine modules, requires login and excludes the unimplemented admin module", async () => {
  const token = jwt.sign({ id: "student", role: "admin" }, secret);
  const response = await fetch(origin + "/api/services", {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.services.length, 9);
  assert.equal(
    data.services.some((service) => service.id === "admin"),
    false,
  );
  // No database is connected in this test run, so modules must not report as healthy.
  assert.ok(data.services.every((service) => service.status === "offline"));
  assert.equal((await fetch(origin + "/api/services")).status, 401);
});

test("every business-service route is reachable through a frontend list, detail, form or action", async () => {
  const { evaluate, context } = frontend();
  const calls = new Set();
  const add = (method, path) =>
    calls.add(`${method} ${path.replace(/\/$/, "")}`);
  evaluate(
    `state.session = { user: { role: 'admin' }, labMode: true }; openDialog = () => {}; formDialog = (title, fields, endpoint, method = 'POST', initial = {}) => { state.form = { title, fields, endpoint, method, initial }; };`,
  );
  const views = evaluate("Object.keys(configs)");
  const rowActions = {
    patients: ["edit", "delete"],
    doctors: ["edit", "delete", "availability"],
    appointments: ["reschedule", "cancel", "status"],
    emr: ["edit", "prescription", "lab-order"],
    lab: ["collect", "result", "cancel"],
    tests: ["edit"],
    pharmacy: ["edit", "restock"],
    billing: ["payment", "cancel"],
    notifications: ["read", "retry"],
    dispenses: [],
  };
  for (const view of views) {
    context.coverageView = view;
    const endpoint = evaluate("configs[coverageView].endpoint");
    add("GET", endpoint);
    add("POST", endpoint);
    if (!["tests", "dispenses"].includes(view)) add("GET", endpoint + "/:id");
    evaluate(
      `state.view = coverageView; state.rows = [{ _id: ':id', date: '2026-12-10', availability: [{ day:'monday',startTime:'09:00',endTime:'17:00' }] }];`,
    );
    for (const action of rowActions[view]) {
      context.coverageAction = action;
      assert.match(
        evaluate("rowActions(state.rows[0], 0)"),
        new RegExp(`data-action="${action}"`),
      );
      evaluate("openAction(coverageAction, 0)");
      const form = evaluate("state.form");
      add(form.method, form.endpoint.replace("%3Aid", ":id"));
      if (action === "availability")
        assert.equal(form.initial.availability[0].day, "monday");
    }
  }
  context.recordCoverageCall = (path) => add("GET", path.split("?")[0]);
  evaluate(
    `api = async path => { recordCoverageCall(path); return { data: {} }; }; state.view = 'emr'; state.filters = { history: 'yes', patientId: ':patientId' };`,
  );
  await evaluate("renderList()");
  // URL encoding is expected for the patient reference.
  if (calls.delete("GET /emr/patient/%3ApatientId"))
    add("GET", "/emr/patient/:patientId");
  evaluate(`state.view = 'pharmacy'; state.filters = { lowStock: 'yes' };`);
  await evaluate("renderList()");
  const prefixes = {
    patients: "/patients",
    doctors: "/doctors",
    appointments: "/appointments",
    emr: "/emr",
    lab: "/lab",
    pharmacy: "/pharmacy",
    billing: "/billing",
    notifications: "/notifications",
  };
  const missing = [];
  let count = 0;
  const routeFiles = {
    patients: "patient",
    doctors: "doctor",
    appointments: "appointment",
    emr: "emr",
    lab: "lab",
    pharmacy: "pharmacy",
    billing: "billing",
    notifications: "notification",
  };
  for (const [service, prefix] of Object.entries(prefixes)) {
    const routes = await readFile(
      new URL(
        `../src/modules/${service}/routes/${routeFiles[service]}Routes.js`,
        import.meta.url,
      ),
      "utf8",
    );
    for (const match of routes.matchAll(
      /router\.(get|post|put|delete)\(\s*['"]([^'"]+)['"]/g,
    )) {
      const key = `${match[1].toUpperCase()} ${prefix + (match[2] === "/" ? "" : match[2])}`;
      count++;
      if (!calls.has(key)) missing.push(key);
    }
  }
  assert.equal(count, 51);
  assert.deepEqual(missing, []);
});

test("all ten data views render backend records, filters, and their available actions", async () => {
  const { nodes, context, evaluate } = frontend();
  evaluate(
    `state.session = { user: { role: 'admin' }, labMode: true }; api = async () => ({total: 1, data: { [configs[state.view].key]: [{_id:'record', firstName:'Alice', lastName:'Demo', name:'Demo medication', patientName:'Alice Demo', date:'2026-12-10', status:'scheduled'}] }});`,
  );
  for (const view of evaluate("Object.keys(configs)")) {
    context.coverageView = view;
    evaluate("state.view = coverageView; state.filters = {};");
    await evaluate("renderList()");
    assert.match(nodes["#list-body"].innerHTML, /data-action="view"/, view);
    assert.match(nodes["#content"].innerHTML, /data-action="create"/, view);
  }
});

test("chart and selector assets load before the application", async () => {
  const page = await (await fetch(origin + "/")).text();
  assert.ok(page.indexOf('src="/workspace.js"') < page.indexOf('src="/app.js"'));
  assert.equal((await fetch(origin + "/workspace.js")).status, 200);
});

test("record selection displays a name while serializing the linked record ID", () => {
  const { evaluate } = frontend();
  evaluate(`state.refs.patients = [{_id:'507f1f77bcf86cd799439011',firstName:'Alice',lastName:'Demo',phone:'1234567890'}];`);
  const html = evaluate(`recordPicker(patientRef, '507f1f77bcf86cd799439011', 'test-')`);
  assert.match(html, /type="hidden" name="patientId" value="507f1f77bcf86cd799439011"/);
  assert.match(html, /value="Alice Demo · 1234567890"/);
  const payload = evaluate(`serialize([patientRef], {querySelector:()=>({value:'507f1f77bcf86cd799439011'})})`);
  assert.equal(payload.patientId, "507f1f77bcf86cd799439011");
  assert.equal(payload.patientName, "Alice Demo");
});

test("linked patient routes preserve supported filters and reject unrelated query keys", () => {
  const { evaluate } = frontend();
  evaluate(`api = async () => ({data:{invoices:[]},total:0}); state.session={user:{role:'admin'}}; location.hash='#billing?patientId=507f1f77bcf86cd799439011&unknown=ignored'; route();`);
  assert.equal(evaluate("state.view"), "billing");
  assert.equal(evaluate("state.filters.patientId"), "507f1f77bcf86cd799439011");
  assert.equal(evaluate("state.filters.unknown"), undefined);
});

test("patient chart sections escape clinical text and render linked records", () => {
  const { evaluate } = frontend();
  const history = evaluate(`patientTabContent('history', [{diagnosis:'<img src=x onerror=alert(1)>',visitDate:'2026-12-01',prescriptions:[{medicine:'Sample medication',dosage:'Recorded dosage'}],vitals:{pulse:'72 bpm'},labOrders:[]}])`);
  assert.doesNotMatch(history, /<img /);
  assert.match(history, /&lt;img/);
  assert.match(history, /Sample medication/);
  assert.match(history, /72 bpm/);
  const summary = evaluate(`patientSummary({dateOfBirth:'2000-01-01',allergies:['<script>unsafe</script>'],chronicConditions:['Example condition']})`);
  assert.doesNotMatch(summary, /<script>/);
  assert.match(summary, /Example condition/);
  assert.match(evaluate(`patientTabContent('lab',[])`), /No lab orders yet/);
});

test("demo records retain unique IDs and resolve their patient and visit links", async () => {
  const models = {};
  const originals = [];
  const files = {
    patients: ['patients', 'Patient'], doctors: ['doctors', 'Doctor'], appointments: ['appointments', 'Appointment'],
    records: ['emr', 'MedicalRecord'], tests: ['lab', 'LabTest'], orders: ['lab', 'LabOrder'],
    drugs: ['pharmacy', 'Drug'], dispenses: ['pharmacy', 'Dispense'], invoices: ['billing', 'Invoice'], notices: ['notifications', 'Notification'],
  };
  try {
    for (const [key, [module, name]] of Object.entries(files)) {
      const Model = (await import(`../src/modules/${module}/models/${name}.js`)).default;
      originals.push([Model, Model.bulkWrite]);
      Model.bulkWrite = async operations => { models[key] = operations.map(operation => operation.updateOne.update.$setOnInsert); return {upsertedCount: operations.length}; };
    }
    const { seedDemoData } = await import('../src/seed/demoData.js');
    await seedDemoData();
    for (const rows of Object.values(models)) assert.equal(new Set(rows.map(row=>row._id)).size, rows.length);
    const patientIds = new Set(models.patients.map(row => row._id));
    const appointmentIds = new Set(models.appointments.map(row => row._id));
    const recordIds = new Set(models.records.map(row => row._id));
    for (const row of [...models.appointments,...models.records,...models.orders,...models.dispenses,...models.invoices]) assert.ok(patientIds.has(row.patientId));
    for (const row of models.records) if (row.appointmentId) assert.ok(appointmentIds.has(row.appointmentId));
    for (const row of [...models.orders,...models.dispenses,...models.invoices]) if (row.recordId) assert.ok(recordIds.has(row.recordId));
    assert.equal(models.records.filter(row=>row.patientId === models.patients[0]._id).length, 3);
  } finally { for (const [Model, original] of originals) Model.bulkWrite = original; }
});

test('patient next steps respect clinical roles and preserve patient context', async () => {
  const ui = frontend();
  ui.evaluate(`state.session = { user: { role: 'admin' } };`);
  const actions = ui.evaluate('patientCareActions()');
  for (const action of ['lab', 'prescribe', 'billing', 'dispenses']) assert.ok(actions.includes(`data-patient-action="${action}"`));
  ui.evaluate(`state.session = { user: { role: 'receptionist' } };`);
  assert.doesNotMatch(ui.evaluate('patientCareActions()'), /data-patient-action="prescribe"/);
  assert.match(ui.evaluate('patientCareActions()'), /data-patient-action="billing"/);
  ui.evaluate(`state.profile = { patient: { _id: 'patient-1', firstName: 'Aarav' } }; state.refs.patients = []; chartSequence = 3;`);
  ui.nodes['#dialog'] = { open: true };
  ui.evaluate(`formDialog = (title, fields, endpoint, method, initial) => { state.form = { title, fields, endpoint, method, initial }; };`);
  await ui.evaluate(`beginPatientAction('billing')`);
  assert.equal(ui.evaluate('state.form.initial.patientId'), 'patient-1');
  assert.equal(ui.evaluate('state.form.endpoint'), '/billing');
  assert.equal(ui.evaluate('state.form.patientId'), 'patient-1');
});

test('form validation stops submission and focuses the first invalid field', () => {
  const ui = frontend();
  ui.evaluate(`globalThis.focused = false; globalThis.message = { hidden: true }; globalThis.formStub = { elements: [{ willValidate: true, validity: { valid: false }, validationMessage: 'Choose a patient.', closest: () => null, focus: () => focused = true }], querySelectorAll: () => [], querySelector: () => message };`);
  assert.equal(ui.evaluate('validateRecordForm(formStub)'), false);
  assert.equal(ui.evaluate('focused'), true);
  assert.equal(ui.evaluate('message.hidden'), false);
  assert.equal(ui.evaluate('message.textContent'), 'Please check the highlighted fields.');
});

test('closing an edited form requires discard and saving prevents closure', () => {
  const ui = frontend();
  let closed = 0, focused = false;
  const warning = { hidden: true, querySelector: () => ({ focus: () => focused = true }) };
  const form = { dataset: { dirty: 'true' }, querySelector: () => warning };
  ui.nodes['#record-form'] = form;
  ui.nodes['#dialog'] = { close: () => closed++ };
  ui.evaluate('closeWorkspaceDialog()');
  assert.equal(closed, 0); assert.equal(warning.hidden, false); assert.equal(focused, true);
  form.dataset.saving = 'true'; ui.evaluate('closeWorkspaceDialog(true)'); assert.equal(closed, 0);
  form.dataset.saving = 'false'; ui.evaluate('closeWorkspaceDialog(true)'); assert.equal(closed, 1);
});

test('care queues distinguish an unavailable source from an empty list', () => {
  const ui = frontend();
  assert.match(ui.evaluate(`workQueue('Today', 'appointments', [], () => '', 'No visits', {}, false)`), /temporarily unavailable/);
  assert.match(ui.evaluate(`workQueue('Today', 'appointments', [], () => '', 'No visits', { date: '2026-12-03' })`), /#appointments\?date=2026-12-03/);
});

test('waiting visits show their position in the list and chart and only offer leaving', () => {
  const { evaluate } = frontend();
  evaluate(`
    state.view = 'appointments';
    state.session = { user: { role: 'admin' } };
    state.rows = [{ _id: 'visit', status: 'waiting', queuePosition: 2, date: '2099-01-08' }];
    openDialog = () => {};
  `);
  assert.ok(evaluate("configs.appointments.filters.find(f => f.name === 'status').options.includes('waiting')"));
  assert.match(evaluate("configs.appointments.columns.at(-1)[1](state.rows[0])"), /Waiting #2/);
  assert.match(evaluate("patientTabContent('appointments', state.rows)"), /Waiting #2/);
  const actions = evaluate("rowActions(state.rows[0], 0)");
  assert.match(actions, /Leave queue/);
  assert.doesNotMatch(actions, /Reschedule|Update status/);
  evaluate("openAction('cancel', 0)");
  assert.equal(evaluate("state.form.endpoint"), '/appointments/visit/cancel');
  assert.equal(evaluate("state.form.method"), 'PUT');
  assert.match(evaluate("rowActions({status:'scheduled'}, 0)"), /Reschedule/);
});

test('booking feedback distinguishes waiting from confirmed, other forms retain their message', () => {
  const { evaluate } = frontend();
  for (const message of ['Appointment booked', 'Added to the waiting queue at position 2.']) {
    assert.equal(evaluate(`savedMessage({endpoint:'/appointments', method:'POST'}, {message:'${message}'})`), message);
  }
  assert.equal(evaluate("savedMessage({endpoint:'/patients', method:'POST'}, {message:'Other'})"), 'Changes saved.');
});
