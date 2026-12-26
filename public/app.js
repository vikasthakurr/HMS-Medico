'use strict';

// Browser workspace for the hospital APIs.
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const paths = {
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  patients: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M16 3a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  doctors: 'M6 3v5a6 6 0 0 0 12 0V3 M4 3h4 M16 3h4 M12 14v3a4 4 0 0 0 8 0v-2 M22 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  appointments: 'M8 2v4 M16 2v4 M3 10h18 M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2 M8 14h2 M14 14h2 M8 18h2',
  emr: 'M14 2H6v20h12V6z M14 2v5h5 M8 12h8 M8 16h8',
  lab: 'M9 2h6 M10 2v7L3 20a1 1 0 0 0 1 2h16a1 1 0 0 0 1-2L14 9V2 M7 14h10',
  pharmacy: 'M9 15 15 9 M4 10a5.7 5.7 0 0 0 8 8l6-6a5.7 5.7 0 0 0-8-8z',
  billing: 'M5 2h14v20l-3-2-4 2-4-2-3 2z M9 7h6 M9 11h6 M9 15h3',
  notifications: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
  search: 'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  plus: 'M12 5v14 M5 12h14', refresh: 'M20 7v5h-5 M4 17v-5h5 M6 6a8 8 0 0 1 13 2 M18 18a8 8 0 0 1-13-2',
  logout: 'M9 4H4v16h5 M14 8l4 4-4 4 M9 12h12', close: 'M6 6l12 12 M18 6 6 18', menu: 'M4 6h16 M4 12h16 M4 18h16'
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.emr}"/></svg>`;
const roles = ['admin', 'doctor', 'nurse', 'receptionist', 'patient', 'lab_technician', 'pharmacist'];
const can = allowed => !allowed || allowed.includes(state.session?.user?.role);
const field = (name, label, type = 'text', extra = {}) => ({ name, label, type, ...extra });
const required = (name, label, type = 'text', extra = {}) => field(name, label, type, { required: true, ...extra });
const patientRef = required('patientId', 'Patient', 'text', { ref: 'patients' });
const doctorRef = required('doctorId', 'Doctor', 'text', { ref: 'doctors' });
const note = field('notes', 'Notes', 'textarea');
const date = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const amount = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(value) || 0);
const fullName = row => [row.firstName, row.lastName].filter(Boolean).join(' ') || row.name || 'Unnamed';
const shortId = value => String(value || '—').slice(-8);
const person = (name, id, type = 'patient') => `<span class="cell-name"><span class="avatar ${avatarClass(name)}">${esc(initials(name || '?'))}</span><span>${type === 'patient' && id ? `<button type="button" class="patient-link" data-action="patient-profile" data-id="${esc(id)}">${esc(name || shortId(id))}</button>` : esc(name || shortId(id))}<small class="cell-secondary">${type === 'patient' ? 'Patient' : 'Care team'} · ${esc(shortId(id))}</small></span></span>`;
const badge = value => `<span class="badge ${esc(String(value || '').replace(/[^a-z_]/g, ''))}">${esc(String(value || 'unknown').replaceAll('_', ' '))}</span>`;
function appointmentBadge(row) {
  if (row.status !== 'waiting' || !row.queuePosition) return badge(row.status);
  return `<span class="badge waiting">Waiting #${esc(row.queuePosition)}</span>`;
}
function savedMessage(form, response) {
  if (form.endpoint === '/appointments' && form.method === 'POST') return response.message;
  return 'Changes saved.';
}
const plain = value => esc(value || '—');

const configs = {
  patients: { title: 'Patients', subtitle: 'A clear view of every patient in your care.', endpoint: '/patients', key: 'patients', create: 'Add patient', roles: ['admin', 'receptionist', 'doctor'], filters: [field('search', 'Search patients', 'search', { placeholder: 'Name, email or phone' })], fields: [required('firstName', 'First name'), required('lastName', 'Last name'), field('email', 'Email', 'email'), required('phone', 'Phone', 'tel'), required('dateOfBirth', 'Date of birth', 'date'), required('gender', 'Gender', 'select', { options: ['female', 'male', 'other'] }), field('bloodGroup', 'Blood group', 'select', { options: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] }), field('userId', 'Linked account ID'), field('allergies', 'Allergies', 'csv'), field('chronicConditions', 'Chronic conditions', 'csv')], columns: [['Patient', row => person(fullName(row), row._id)], ['Contact', row => `${plain(row.email)}<small class="cell-secondary">${plain(row.phone)}</small>`], ['Date of birth', row => date(row.dateOfBirth)], ['Gender', row => plain(row.gender)], ['Blood group', row => plain(row.bloodGroup)]] },
  doctors: { title: 'Care team', subtitle: 'People, specializations and schedules, together.', endpoint: '/doctors', key: 'doctors', create: 'Add team member', roles: ['admin'], filters: [field('search', 'Search care team', 'search'), field('department', 'Department'), field('specialization', 'Specialization')], fields: [required('firstName', 'First name'), required('lastName', 'Last name'), required('email', 'Email', 'email'), required('phone', 'Phone', 'tel'), field('staffType', 'Staff type', 'select', { options: ['doctor', 'nurse', 'lab_technician', 'pharmacist'], value: 'doctor' }), field('department', 'Department'), field('specialization', 'Specialization'), field('licenseNumber', 'License number'), field('consultationFee', 'Consultation fee', 'number'), field('experienceYears', 'Years of experience', 'number'), field('userId', 'Linked account ID')], columns: [['Team member', row => person(fullName(row), row._id, 'doctor')], ['Department', row => plain(row.department)], ['Specialization', row => plain(row.specialization)], ['Role', row => badge(row.staffType)], ['Consultation', row => amount(row.consultationFee)]] },
  appointments: { title: 'Appointments', subtitle: 'Keep every visit on schedule.', endpoint: '/appointments', key: 'appointments', create: 'Book appointment', filters: [field('date', 'Date', 'date'), field('patientId', 'Patient ID'), field('doctorId', 'Doctor ID'), field('status', 'Status', 'select', { options: ['scheduled', 'waiting', 'completed', 'cancelled', 'no_show'] })], fields: [patientRef, doctorRef, required('date', 'Visit date', 'date'), required('startTime', 'Start time', 'time'), required('endTime', 'End time', 'time'), field('reason', 'Reason for visit', 'textarea')], columns: [['Patient', row => person(row.patientName, row.patientId)], ['Doctor', row => plain(row.doctorName || shortId(row.doctorId))], ['Visit', row => `${date(row.date)}<small class="cell-secondary">${esc(row.startTime)} – ${esc(row.endTime)}</small>`], ['Status', appointmentBadge]] },
  emr: { title: 'Medical records', subtitle: 'The complete story behind every visit.', endpoint: '/emr', key: 'records', create: 'Create record', roles: ['admin', 'doctor'], filters: [field('patientId', 'Patient ID'), field('doctorId', 'Doctor ID'), field('history', 'View', 'select', { options: [['', 'All records'], ['yes', 'Patient history']] })], fields: [patientRef, doctorRef, field('visitDate', 'Visit date', 'date'), field('appointmentId', 'Appointment ID'), field('symptoms', 'Symptoms', 'csv'), field('diagnosis', 'Diagnosis', 'textarea'), note, field('followUpDate', 'Follow-up date', 'date')], columns: [['Patient', row => person(row.patientName, row.patientId)], ['Visit date', row => date(row.visitDate)], ['Diagnosis', row => plain(row.diagnosis)], ['Prescriptions', row => esc(row.prescriptions?.length || 0)], ['Lab orders', row => esc(row.labOrders?.length || 0)]] },
  lab: { title: 'Lab orders', subtitle: 'From sample collection to results.', endpoint: '/lab/orders', key: 'orders', create: 'Order test', roles: ['admin', 'doctor'], filters: [field('patientId', 'Patient ID'), field('status', 'Status', 'select', { options: ['ordered', 'sample_collected', 'completed', 'cancelled'] })], fields: [patientRef, field('doctorId', 'Doctor', 'text', { ref: 'doctors' }), required('testId', 'Lab test', 'text', { ref: 'tests' }), required('testName', 'Test name'), field('recordId', 'Medical record ID')], columns: [['Patient', row => person(row.patientName, row.patientId)], ['Test', row => plain(row.testName)], ['Ordered', row => date(row.createdAt)], ['Status', row => badge(row.status)], ['Result', row => plain(row.result)]] },
  tests: { title: 'Test catalog', subtitle: 'Available diagnostics and sample requirements.', endpoint: '/lab/tests', key: 'tests', create: 'Add lab test', roles: ['admin'], noPaging: true, filters: [field('search', 'Search tests', 'search'), field('category', 'Category')], fields: [required('name', 'Test name'), field('code', 'Test code'), field('category', 'Category'), field('sampleType', 'Sample type'), field('price', 'Price', 'number')], columns: [['Test', row => plain(row.name)], ['Code', row => plain(row.code)], ['Category', row => plain(row.category)], ['Sample', row => plain(row.sampleType)], ['Price', row => amount(row.price)]] },
  pharmacy: { title: 'Pharmacy', subtitle: 'A healthy inventory for better care.', endpoint: '/pharmacy/drugs', key: 'drugs', create: 'Add medication', roles: ['admin', 'pharmacist'], noPaging: true, filters: [field('search', 'Search medications', 'search'), field('category', 'Category'), field('lowStock', 'Inventory view', 'select', { options: [['', 'All medications'], ['yes', 'Low stock']] })], fields: [required('name', 'Medication name'), field('brand', 'Brand'), field('category', 'Category'), field('stock', 'Stock quantity', 'number'), field('reorderLevel', 'Reorder level', 'number'), field('price', 'Unit price', 'number'), field('expiryDate', 'Expiry date', 'date')], columns: [['Medication', row => `${plain(row.name)}<small class="cell-secondary">${plain(row.brand)}</small>`], ['Category', row => plain(row.category)], ['In stock', row => esc(row.stock ?? 0)], ['Reorder level', row => esc(row.reorderLevel ?? 0)], ['Unit price', row => amount(row.price)], ['Expiry', row => date(row.expiryDate)]] },
  dispenses: { title: 'Dispensing', subtitle: 'Medication issued to patients.', endpoint: '/pharmacy/dispense', key: 'dispenses', create: 'Dispense medication', roles: ['admin', 'pharmacist'], filters: [field('patientId', 'Patient ID')], fields: [patientRef, field('recordId', 'Medical record ID'), required('items', 'Medications', 'repeater', { fields: [required('drugId', 'Medication', 'text', { ref: 'drugs' }), required('quantity', 'Quantity', 'number', { min: 1, step: 1, value: 1 })] })], columns: [['Patient', row => person(row.patientName, row.patientId)], ['Dispensed', row => date(row.createdAt)], ['Medications', row => esc(row.items?.length || 0)], ['Total', row => amount(row.totalAmount)]] },
  billing: { title: 'Billing', subtitle: 'Charges, payments and balances in one place.', endpoint: '/billing', key: 'invoices', create: 'Create invoice', roles: ['admin', 'receptionist'], filters: [field('patientId', 'Patient ID'), field('status', 'Status', 'select', { options: ['unpaid', 'partial', 'paid', 'cancelled'] })], fields: [patientRef, field('recordId', 'Medical record ID'), required('items', 'Invoice items', 'repeater', { fields: [required('description', 'Description'), field('category', 'Category'), required('quantity', 'Quantity', 'number', { min: 1, value: 1 }), required('unitPrice', 'Unit price', 'number')] }), field('tax', 'Tax amount', 'number'), field('discount', 'Discount amount', 'number')], columns: [['Patient', row => person(row.patientName, row.patientId)], ['Invoice', row => plain(shortId(row._id))], ['Created', row => date(row.createdAt)], ['Total', row => amount(row.balance)], ['Balance', row => amount(row.balance)], ['Status', row => badge(row.status)]] },
  notifications: { title: 'Notifications', subtitle: 'Stay connected with patients and your care team.', endpoint: '/notifications', key: 'notifications', create: 'Send notification', roles: ['admin', 'doctor', 'receptionist', 'lab_technician'], filters: [field('recipientId', 'Recipient ID'), field('status', 'Status', 'select', { options: ['pending', 'sent', 'failed'] }), field('type', 'Type', 'select', { options: ['appointment_reminder', 'lab_result', 'payment', 'general'] })], fields: [field('recipientId', 'Recipient account ID'), required('recipient', 'Email or phone'), required('channel', 'Channel', 'select', { options: ['email', 'sms'], value: 'email' }), field('type', 'Type', 'select', { options: ['general', 'appointment_reminder', 'lab_result', 'payment'], value: 'general' }), field('subject', 'Subject'), required('message', 'Message', 'textarea')], columns: [['Recipient', row => plain(row.recipient)], ['Subject', row => plain(row.subject || row.type)], ['Channel', row => badge(row.channel)], ['Status', row => badge(row.status)], ['Read', row => row.isRead ? 'Read' : 'Unread']] }
};
configs.patients.fields.push(
  field('address', 'Address', 'group', { fields: [field('street', 'Street'), field('city', 'City'), field('state', 'State'), field('zipCode', 'Postal code'), field('country', 'Country')] }),
  field('emergencyContact', 'Emergency contact', 'group', { fields: [field('name', 'Contact name'), field('relation', 'Relationship'), field('phone', 'Contact phone', 'tel')] }),
  field('insurance', 'Insurance', 'group', { fields: [field('provider', 'Provider'), field('policyNumber', 'Policy number'), field('validTill', 'Valid until', 'date')] })
);
configs.doctors.fields.push(field('qualifications', 'Qualifications', 'csv'));
for (const view of ['pharmacy', 'tests']) configs[view].fields.push(field('isActive', 'Catalog visibility', 'select', { options: [['true', 'Active'], ['false', 'Inactive']], valueType: 'boolean' }));
configs.doctors.filters.push(field('staffType', 'Staff type', 'select', { options: ['doctor', 'nurse', 'lab_technician', 'pharmacist'] }));
configs.emr.fields.push(field('vitals', 'Vitals', 'group', { fields: [field('bloodPressure', 'Blood pressure'), field('temperature', 'Temperature'), field('pulse', 'Pulse'), field('weight', 'Weight'), field('height', 'Height')] }));
let savedSession;
try { savedSession = JSON.parse(sessionStorage.getItem('medico.session') || 'null'); } catch { savedSession = null; }
for (const config of Object.values(configs)) config.filters = config.filters.map(f => f.name === 'patientId' ? { ...f, label: 'Patient', ref: 'patients' } : f.name === 'doctorId' ? { ...f, label: 'Doctor', ref: 'doctors' } : f);
const state = { session: savedSession?.accessToken && savedSession?.user ? savedSession : null, page: 1, limit: 10, filters: {}, rows: [], view: 'overview', sequence: 0, refs: {}, form: null };
let refreshPromise;
let toastTimer;
const storeSession = session => { state.session = session; try { session ? sessionStorage.setItem('medico.session', JSON.stringify(session)) : sessionStorage.removeItem('medico.session'); } catch { /* The current page still works if browser storage is disabled. */ } };
function toast(message) { $('#toast').textContent = message; $('#toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').hidden = true, 4500); }
async function api(endpoint, options = {}, retry = true) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let response;
  try {
    response = await fetch(`/api${endpoint}`, { method: options.method || 'GET', signal: controller.signal, headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(state.session?.accessToken ? { Authorization: `Bearer ${state.session.accessToken}` } : {}) }, ...(options.body ? { body: JSON.stringify(options.body) } : {}) });
  } catch (error) { throw new Error(error.name === 'AbortError' ? 'The request timed out. Please try again.' : 'Cannot reach the server. Check your connection and try again.'); }
  finally { clearTimeout(timeout); }
  let data;
  try { data = await response.json(); } catch { throw new Error(`The server returned an unexpected response (${response.status}).`); }
  if (response.status === 401 && retry && state.session?.refreshToken && !endpoint.startsWith('/auth/')) {
    try {
      if (!refreshPromise) refreshPromise = api('/auth/refresh-token', { method: 'POST', body: { refreshToken: state.session.refreshToken } }, false).then(result => storeSession({ ...state.session, ...result.data })).finally(() => refreshPromise = null);
      await refreshPromise;
    } catch (error) {
      if (error.status === 401) { storeSession(null); $('#dialog').close(); renderAuth(); }
      throw error;
    }
    return api(endpoint, options, false);
  }
  if (!response.ok) { const error = new Error(data.message || `Request failed (${response.status}).`); error.status = response.status; error.fields = data.fields || []; error.requestId = data.requestId || response.headers?.get('x-request-id'); throw error; }
  return data;
}
const brand = () => '<div class="brand"><span class="brand-mark" aria-hidden="true">+</span><span><span class="brand-name">medico<span class="muted">.</span></span><small>Hospital workspace</small></span></div>';
const actionButton = (action, label, extra = '', variant = '') => `<button type="button" class="button ${variant}" data-action="${action}" ${extra}>${esc(label)}</button>`;
function renderAuth(mode = 'login') {
  state.sequence++;
  const registering = mode === 'register';
  const title = { login: 'Welcome back', register: 'Create your account', forgot: 'Reset your password', reset: 'Choose a new password' }[mode];
  const fields = mode === 'register' ? [required('firstName', 'First name'), required('lastName', 'Last name'), required('email', 'Email address', 'email'), required('password', 'Password', 'password', { minLength: 6 }), required('role', 'Account role', 'select', { options: roles, value: 'patient' })] : mode === 'forgot' ? [required('email', 'Email address', 'email')] : mode === 'reset' ? [required('token', 'Reset token'), required('newPassword', 'New password', 'password', { minLength: 6 })] : [required('email', 'Email address', 'email'), required('password', 'Password', 'password')];
  $('#app').innerHTML = `<div class="auth-layout"><aside class="auth-aside">${brand()}<div class="auth-copy"><span class="training-tag">CONNECTED CARE, SIMPLIFIED</span><h1>A little less admin.<br>A lot more care.</h1><p>One thoughtful workspace for your patients, your team, and every moment of care.</p></div><footer>HMS Medico · Hospital management system</footer></aside><main class="auth-main"><div class="auth-card"><div class="eyebrow">YOUR CARE WORKSPACE</div><h2>${title}</h2><p class="subtitle">${registering ? 'Set up an account to access the hospital workspace.' : mode === 'login' ? 'Sign in to pick up where you left off.' : 'Use the hospital account recovery service.'}</p><div id="auth-error" class="error" role="alert" hidden></div><form id="auth-form" data-mode="${mode}">${fields.map(f => renderField(f)).join('')}<button class="button" type="submit">${registering ? 'Create account' : mode === 'login' ? 'Sign in' : mode === 'forgot' ? 'Request reset' : 'Update password'}</button>${mode === 'login' ? '<div class="auth-tools"><button type="button" class="text-button" data-action="auth-forgot">Forgot password?</button><span>Secure session</span></div>' : ''}</form><p class="auth-switch">${mode === 'login' ? 'New to Medico?' : 'Already have an account?'} <button type="button" data-action="auth-${mode === 'login' ? 'register' : 'login'}">${mode === 'login' ? 'Create an account' : 'Sign in'}</button></p><p class="auth-switch"><button type="button" data-action="home">Back to homepage</button></p></div></main></div>`;
}
function shell() {
  const user = state.session?.user || { firstName: 'Visitor', role: 'Guest' };
  $('#app').innerHTML = `<aside class="sidebar" id="sidebar">${brand()}<div class="nav-label">WORKSPACE</div><nav class="nav" aria-label="Main navigation">${[['overview', 'Overview'], ['patients', 'Patients'], ['doctors', 'Care team'], ['appointments', 'Appointments'], ['emr', 'Medical records'], ['lab', 'Laboratory'], ['pharmacy', 'Pharmacy'], ['billing', 'Billing'], ['notifications', 'Notifications'], ['services', 'Service status']].map(([key, title]) => `<a href="#${key}" data-nav="${key}">${icon(key)}<span>${title}</span></a>`).join('')}</nav><div class="side-footer"><strong>Care comes first.</strong>Everything else, in one place.</div></aside><main class="main"><header class="topbar"><button type="button" class="icon-button mobile-menu" data-action="menu" aria-label="Toggle navigation" aria-expanded="false">${icon('menu')}</button><div class="breadcrumb">Workspace<span>/</span><strong id="breadcrumb">Overview</strong></div><form id="quick-search" class="quick-search">${icon('search')}<input type="search" name="search" aria-label="Find a patient" placeholder="Find a patient…"><span aria-hidden="true">Search</span></form><div class="top-right"><span class="date-label">${new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long' })}</span>${state.session && !state.session.labMode ? `<button type="button" class="icon-button" data-action="account" aria-label="Account settings">${icon('doctors')}</button>` : ''}<div class="user"><span class="avatar">${esc((user.firstName?.[0] || '') + (user.lastName?.[0] || ''))}</span><div><div class="user-name">${esc(fullName(user))}</div><div class="user-role">${esc(user.role?.replaceAll('_', ' '))}</div></div></div>${state.session?.labMode ? '<span class="badge">Student lab</span>' : state.session ? `<button type="button" class="icon-button" data-action="logout" aria-label="Sign out">${icon('logout')}</button>` : actionButton('auth-login', 'Sign in')}</div></header><div class="content" id="content" aria-live="polite"></div></main>`;
}
function heading(title, subtitle, controls = '') { return `<div class="page-heading"><div><div class="eyebrow">Hospital workspace</div><h1>${esc(title)}</h1><p class="subtitle">${esc(subtitle)}</p></div>${controls}</div>`; }
const footer = () => '<footer class="page-footer"><span>HMS Medico · A connected care workspace</span><span>Patient care, thoughtfully organized.</span></footer>';
function route() {
  if (!$('#content')) shell();
  const [viewName, query = ''] = location.hash.slice(1).split('?');
  const next = viewName || 'overview';
  state.view = next === 'overview' || next === 'services' || configs[next] ? next : 'overview';
  const allowedFilters = new Set(configs[state.view]?.filters.map(f => f.name) || []);
  state.page = 1; state.filters = Object.fromEntries([...new URLSearchParams(query)].filter(([key]) => allowedFilters.has(key))); state.rows = [];
  const activeNav = ['tests'].includes(state.view) ? 'lab' : state.view === 'dispenses' ? 'pharmacy' : state.view;
  document.querySelectorAll('[data-nav]').forEach(link => { link.classList.toggle('active', link.dataset.nav === activeNav); link.dataset.nav === activeNav ? link.setAttribute('aria-current', 'page') : link.removeAttribute('aria-current'); });
  const viewTitle = state.view === 'services' ? 'Service status' : configs[state.view]?.title || 'Overview';
  $('#breadcrumb').textContent = viewTitle;
  document.title = `${viewTitle} · Medico`;
  $('#sidebar').classList.remove('open');
  $('.mobile-menu').setAttribute('aria-expanded', 'false');
  if (state.view === 'services') return renderServiceStatus();
  if (!state.session && state.view !== 'overview') {
    $('#content').innerHTML = `${heading(configs[state.view].title, configs[state.view].subtitle)}<section class="panel"><div class="empty"><strong>Your care workspace is ready</strong><p>Sign in to view and manage ${esc(configs[state.view].title.toLowerCase())}.</p>${actionButton('auth-login', 'Sign in')}</div></section>${footer()}`;
    return;
  }
  state.view === 'overview' ? renderDashboard() : renderList();
}
async function renderDashboard() {
  const sequence = ++state.sequence;
  $('#content').innerHTML = `${heading('Overview', 'A little clarity for your day ahead.', `<a class="button" href="#appointments">${icon('plus')}Book appointment</a>`)}<section class="hero"><div><h2>Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, ${esc(state.session?.user?.firstName || 'there')}.</h2><p>Your patients, your team, your day. Everything you need to keep care moving, all in one place.</p><a href="#patients" class="button secondary">Explore patient directory</a></div><div class="hero-art" aria-hidden="true"><span class="hero-cross">+</span></div></section><div id="dashboard-data" class="skeleton">Loading your workspace…</div>${footer()}`;
  if (!state.session) {
    $('#dashboard-data').className = '';
    $('#dashboard-data').innerHTML = `<section class="stats" aria-label="Hospital summary">${[['patients', 'Total patients'], ['appointments', 'Scheduled visits'], ['doctors', 'Care team'], ['billing', 'Unpaid invoices']].map(([key, label]) => `<article class="stat"><div class="stat-label">${label}<span class="stat-icon">${icon(key)}</span></div><div class="stat-value">—</div><span class="stat-note">Sign in to view live data</span></article>`).join('')}</section><div class="dashboard-grid"><section class="panel"><div class="panel-head"><h2>Your hospital, in one place</h2></div><div class="quick-links">${[['patients', 'Patient directory', 'Find patients and manage their details.'], ['appointments', 'Appointments', 'Plan visits and keep care on schedule.'], ['emr', 'Medical records', 'Follow visits, prescriptions and lab orders.'], ['pharmacy', 'Pharmacy', 'Manage medication inventory and dispensing.']].map(([key, label, hint]) => `<a class="quick-link" href="#${key}">${icon(key)}<span>${label}<small>${hint}</small></span></a>`).join('')}</div></section><section class="panel"><div class="panel-head"><h2>Welcome to Medico</h2></div><div class="dialog-body"><p class="subtitle">Explore the workspace, then sign in when you are ready to work with patient records and hospital services.</p><div class="record-actions">${actionButton('auth-login', 'Sign in')}${actionButton('auth-register', 'Create account', '', 'secondary')}</div></div></section></div>`;
    return;
  }
  const sources = [['patients', '/patients?limit=1'], ['doctors', '/doctors?limit=1'], ['appointments', '/appointments?limit=5&status=scheduled'], ['billing', '/billing?limit=1&status=unpaid']];
  const results = await Promise.allSettled(sources.map(([, endpoint]) => api(endpoint)));
  if (sequence !== state.sequence || !$('#dashboard-data')) return;
  const get = key => { const result = results[sources.findIndex(source => source[0] === ({ patients: 'doctors', doctors: 'patients' }[key] || key))]; return result.status === 'fulfilled' ? result.value : null; };
  const errors = results.filter(result => result.status === 'rejected');
  const visits = get('appointments')?.data?.appointments || [];
  $('#dashboard-data').className = '';
  $('#dashboard-data').innerHTML = `<div id="work-queues" class="skeleton">Loading today's care queues…</div>${errors.length ? `<div class="error" role="alert">Some workspace data could not be loaded. ${esc(errors[0].reason.message)} ${actionButton('refresh', 'Try again', '', 'small secondary')}</div>` : ''}<section class="stats" aria-label="Hospital summary">${[['patients', 'Total patients', 'Patient directory'], ['appointments', 'Scheduled visits', 'All upcoming appointments'], ['doctors', 'Care team', 'Active staff members'], ['billing', 'Unpaid invoices', 'Awaiting payment']].map(([key, label, hint]) => `<article class="stat"><div class="stat-label">${label}<span class="stat-icon">${icon(key)}</span></div><div class="stat-value">${get(key) ? esc(get(key).total ?? get(key).results ?? 0) : '—'}</div><span class="stat-note">${hint}</span></article>`).join('')}</section><div class="dashboard-grid"><section class="panel"><div class="panel-head"><div><h2>Upcoming appointments</h2><p>The next scheduled visits across your hospital</p></div><a class="panel-link" href="#appointments">View all</a></div>${visits.length ? `<div class="table-wrap"><table><thead><tr><th>Patient</th><th>Visit</th><th>Status</th></tr></thead><tbody>${visits.map(row => `<tr><td>${person(row.patientName, row.patientId)}</td><td>${date(row.date)}<small class="cell-secondary">${esc(row.startTime)} – ${esc(row.endTime)}</small></td><td>${badge(row.status)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty"><strong>${get('appointments') ? 'Room for the next visit' : 'Appointments unavailable'}</strong>${get('appointments') ? 'Scheduled appointments will appear here.' : 'Start the appointment service and try again.'}</div>`}</section><div><section class="panel"><div class="panel-head"><h2>Care, without the extra clicks</h2></div><div class="quick-links">${[['patients', 'Patient directory', 'Find someone. Pick up their care.'], ['emr', 'Clinical records', 'Every visit has a story.'], ['lab', 'Laboratory', 'Track samples and review results.'], ['pharmacy', 'Medication inventory', 'Keep essential care in stock.']].map(([key, label, hint]) => `<a class="quick-link" href="#${key}">${icon(key)}<span>${label}<small>${hint}</small></span></a>`).join('')}</div></section><aside class="note"><strong>One workspace. Every step of care.</strong><p>Use the directory to find a patient, book a visit, and follow their records through diagnostics and billing.</p></aside></div></div>`;
  loadWorkQueues(sequence);
}
async function renderServiceStatus() {
  const sequence = ++state.sequence;
  $('#content').innerHTML = `${heading('Service status', 'Live HTTP availability of every implemented backend service.', actionButton('refresh', 'Check again', '', 'secondary'))}<section class="panel"><div id="service-status" class="skeleton">Checking all nine services…</div></section><aside class="note"><strong>Availability and coverage</strong><p>Patients, care team, appointments, medical records, laboratory, pharmacy, billing and notifications have workspace pages. Authentication is bypassed automatically in student lab mode. Admin / analytics is planned in the backend and has no implemented service.</p><p>If services are offline, check their startup logs and MongoDB connection settings. An online health endpoint confirms HTTP availability; it does not verify every database operation.</p></aside>${footer()}`;
  try {
    const { data } = await api('/services');
    if (sequence !== state.sequence || !$('#service-status')) return;
    $('#service-status').className = '';
    $('#service-status').innerHTML = `<div class="table-wrap"><table><thead><tr><th>Service</th><th>Status</th><th>Response time</th></tr></thead><tbody>${data.services.map(service => `<tr><td>${esc(service.name)}</td><td>${badge(service.status)}</td><td>${esc(service.latencyMs)} ms</td></tr>`).join('')}</tbody></table></div><div class="pagination">Checked ${esc(new Date(data.checkedAt).toLocaleTimeString())} · ${data.services.filter(service => service.status === 'online').length} of ${data.services.length} online</div>`;
  } catch (error) {
    if (sequence === state.sequence && $('#service-status')) { $('#service-status').className = 'empty'; $('#service-status').innerHTML = `<div class="error" role="alert">${esc(error.message)}</div>`; }
  }
}
function refreshView() {
  if (state.view === 'services') return renderServiceStatus();
  return state.view === 'overview' ? renderDashboard() : renderList();
}
function toolbarExtras() {
  if (state.view === 'lab') return '<a class="button secondary" href="#tests">Test catalog</a>';
  if (state.view === 'tests') return '<a class="button secondary" href="#lab">Lab orders</a>';
  if (state.view === 'pharmacy') return '<a class="button secondary" href="#dispenses">Dispensing</a>';
  if (state.view === 'dispenses') return '<a class="button secondary" href="#pharmacy">Inventory</a>';
  return '';
}
async function renderList() {
  const sequence = ++state.sequence;
  const config = configs[state.view];
  $('#content').innerHTML = `${heading(config.title, config.subtitle, can(config.roles) ? `<button class="button" type="button" data-action="create">${icon('plus')}${config.create}</button>` : '')}<section class="panel"><form id="filters" class="toolbar">${config.filters.map(f => `<label>${esc(f.label)}${input(f, state.filters[f.name] ?? '', 'filter-')}</label>`).join('')}<button type="submit" class="button secondary">Apply filters</button>${actionButton('clear-filters', 'Clear', '', 'secondary')}${toolbarExtras()}</form><div id="list-body" class="skeleton">Loading ${esc(config.title.toLowerCase())}…</div></section>${footer()}`;
  hydrateRecordPickers($('#filters'));
  try {
    const params = new URLSearchParams(Object.entries(state.filters).filter(([key, value]) => value && !['history', 'lowStock'].includes(key)));
    let endpoint = config.endpoint;
    if (state.view === 'emr' && state.filters.history === 'yes') {
      if (!state.filters.patientId) throw new Error('Enter a patient ID to view their history.');
      endpoint = `/emr/patient/${encodeURIComponent(state.filters.patientId)}`;
      params.delete('patientId'); params.delete('doctorId');
    }
    if (state.view === 'pharmacy' && state.filters.lowStock === 'yes') endpoint = '/pharmacy/drugs/low-stock';
    const paging = !config.noPaging && !(state.view === 'emr' && state.filters.history === 'yes');
    if (paging) { params.set('page', state.page); params.set('limit', state.limit); }
    const response = await api(`${endpoint}?${params}`);
    if (sequence !== state.sequence || !$('#list-body')) return;
    state.rows = response.data?.[config.key] || [];
    const total = response.total ?? response.results ?? state.rows.length;
    $('#list-body').className = '';
    $('#list-body').innerHTML = `${state.rows.length ? `<div class="table-wrap"><table><thead><tr>${config.columns.map(([label]) => `<th scope="col">${esc(label)}</th>`).join('')}<th scope="col">Details</th></tr></thead><tbody>${state.rows.map((row, index) => `<tr>${config.columns.map(([, render]) => `<td>${render(row)}</td>`).join('')}<td>${actionButton('view', 'View', `data-index="${index}"`, 'secondary small')}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty"><strong>No ${esc(config.title.toLowerCase())} to show</strong><p>${Object.values(state.filters).some(Boolean) ? 'No records match these filters. Clear them to see more.' : 'Start with the first record. Saved records will appear here.'}</p>${Object.values(state.filters).some(Boolean) ? actionButton('clear-filters', 'Clear filters', '', 'secondary small') : can(config.roles) ? actionButton('create', config.create, '', 'secondary small') : ''}</div>`}<div class="pagination"><span>${esc(total)} ${total === 1 ? 'record' : 'records'}${paging ? ` · Page ${state.view === 'patients' ? state.page - 1 : state.page}` : ''}</span>${paging ? `<div class="pagination-controls"><label>Per page <select id="page-size" aria-label="Records per page">${[5, 10, 20, 50].map(size => `<option ${state.limit === size ? 'selected' : ''}>${size}</option>`).join('')}</select></label>${actionButton('previous', 'Previous', state.page <= 1 ? 'disabled' : '', 'secondary small')}${actionButton('next', 'Next', state.page * state.limit >= total ? 'disabled' : '', 'secondary small')}</div>` : ''}</div>`;
  } catch (error) { if (sequence === state.sequence && $('#list-body')) { $('#list-body').className = ''; $('#list-body').innerHTML = `<div class="empty"><div class="error" role="alert">${esc(error.message)}</div>${actionButton('refresh', 'Try again', '', 'secondary')}</div>`; } }
}
function input(f, value = f.value ?? '', prefix = '') {
  if (f.ref) return recordPicker(f, value, prefix);
  const attrs = `name="${esc(f.name)}" id="${prefix}${esc(f.name)}" ${f.required ? 'required' : ''} ${f.minLength ? `minlength="${f.minLength}"` : ''}`;
  if (f.type === 'select') return `<select ${attrs}>${!f.required || value === '' ? '<option value="">Select…</option>' : ''}${f.options.map(option => { const [key, label] = Array.isArray(option) ? option : [option, option.replaceAll('_', ' ')]; return `<option value="${esc(key)}" ${String(key) === String(value) ? 'selected' : ''}>${esc(label)}</option>`; }).join('')}</select>`;
  if (f.type === 'textarea') return `<textarea ${attrs}>${esc(value)}</textarea>`;
  return `<input ${attrs} type="${f.type === 'csv' ? 'text' : esc(f.type)}" value="${esc(value)}" ${f.type === 'number' ? `min="${f.min ?? 0}" step="${f.step ?? 'any'}"` : ''} ${f.ref ? `list="ref-${f.ref}" placeholder="Choose a record or paste its ID"` : `placeholder="${esc(f.placeholder || '')}"`} ${f.type === 'password' ? 'autocomplete="off"' : ''}>`;
}
let fieldId = 0;
function renderField(f, value) {
  if (f.type === 'group') return `<fieldset class="field wide field-group" data-group="${esc(f.name)}"><legend>${esc(f.label)}</legend><div class="form-grid">${f.fields.map(child => renderField(child, value?.[child.name])).join('')}</div></fieldset>`;
  if (f.type === 'repeater') return `<div class="field wide"><span class="field-label">${esc(f.label)} *</span><div class="repeater" data-repeater="${esc(f.name)}"><div class="repeat-rows">${Array.isArray(value) && value.length ? value.map(row => repeatRow(f, row)).join('') : repeatRow(f)}</div>${actionButton('add-row', 'Add another item', `data-field="${esc(f.name)}"`, 'secondary small')}</div></div>`;
  const id = `field-${++fieldId}-`;
  return `<div class="field ${f.type === 'textarea' ? 'wide' : ''}"><label class="field-label" for="${id}${esc(f.name)}">${esc(f.label)}${f.required ? ' *' : ''}</label>${input(f, value ?? f.value ?? '', id)}${f.type === 'csv' ? '<small>Separate entries with commas.</small>' : ''}</div>`;
}
function repeatRow(f, value = {}) { return `<div class="repeat-row">${f.fields.map(child => renderField(child, value[child.name])).join('')}${actionButton('remove-row', 'Remove item', '', 'secondary small')}</div>`; }
function openDialog(title, content) {
  const dialog = $('#dialog');
  chartSequence++;
  if (dialog.open) dialog.close();
  dialog.classList.remove('patient-chart');
  dialog.innerHTML = `<header class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button type="button" class="icon-button" data-action="close" aria-label="Close dialog">${icon('close')}</button></header>${content}`;
  dialog.showModal();
}
function formDialog(title, fields, endpoint, method = 'POST', initial = {}) {
  state.form = { fields, endpoint, method };
  openDialog(title, `<form id="record-form" novalidate><div class="dialog-body"><div id="form-error" class="error" role="alert" hidden></div><div class="form-grid">${renderFormFields(fields, initial, endpoint)}</div><div id="reference-options"></div></div><div class="unsaved-warning" role="alert" hidden><span>You have unsaved changes.</span>${actionButton('keep-editing', 'Keep editing', '', 'secondary small')}${actionButton('discard-changes', 'Discard changes', '', 'danger small')}</div><footer class="dialog-footer">${actionButton('close', 'Cancel', '', 'secondary')}<button type="submit" class="button">Save changes</button></footer></form>`);
  hydrateReferences(fields);
}
async function hydrateReferences() {
  return hydrateRecordPickers($('#record-form'));
}

function serialize(fields, parent) {
  const body = {};
  for (const f of fields) {
    if (f.type === 'group') { const value = serialize(f.fields, parent.querySelector(`[data-group="${f.name}"]`)); if (Object.keys(value).length) body[f.name] = value; continue; }
    if (f.type === 'repeater') { const group = parent.querySelector(`[data-repeater="${f.name}"]`); body[f.name] = [...group.querySelectorAll('.repeat-row')].map(row => serialize(f.fields, row)); continue; }
    const value = parent.querySelector(`[name="${f.name}"]`)?.value ?? '';
    if (value === '') continue;
    body[f.name] = f.valueType === 'boolean' ? value === 'true' || value === true : f.type === 'number' ? Number(value) : f.type === 'csv' ? value.split(',').map(item => item.trim()).filter(Boolean) : value;
    if (f.ref && ['patientId', 'doctorId', 'testId'].includes(f.name)) {
      const match = state.refs[f.ref]?.find(row => row._id === value);
      if (match) body[f.name.replace('Id', 'Name')] = fullName(match);
    }
  }
  return body;
}
function detailValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) return value.length ? value.map(item => `<div class="detail-list">${typeof item === 'object' ? details(item) : esc(item)}</div>`).join('') : '<span class="muted">No entries</span>';
  if (typeof value === 'object') return details(value);
  return esc(String(value));
}
function details(row) {
  return `<div class="detail-grid">${Object.entries(row).filter(([key]) => !['__v', 'password', 'refreshToken', 'passwordResetToken'].includes(key)).map(([key, value]) => `<div class="${typeof value === 'object' && value !== null ? 'detail-section' : ''}"><div class="detail-label">${esc(key === '_id' ? 'Record ID' : key.replace(/([A-Z])/g, ' $1'))}</div><div class="detail-value">${detailValue(value)}</div></div>`).join('')}</div>`;
}
function rowActions(row, index) {
  const view = state.view;
  const button = (action, label) => actionButton(action, label, `data-index="${index}"`, 'secondary small');
  let actions = '';
  if (['patients', 'doctors', 'emr', 'tests', 'pharmacy'].includes(view) && can(configs[view].roles)) actions += button('edit', 'Edit details');
  if (['patients', 'doctors'].includes(view) && can(['admin'])) actions += button('delete', 'Deactivate');
  if (view === 'patients') actions += button('history', 'Patient history');
  if (view === 'doctors' && can(['admin', 'doctor'])) actions += button('availability', 'Update availability');
  if (view === 'appointments') {
    if (row.status === 'waiting') {
      actions += button('cancel', 'Leave queue');
    } else {
      actions += button('reschedule', 'Reschedule') + button('cancel', 'Cancel visit');
      if (can(['admin', 'doctor', 'receptionist'])) actions += button('status', 'Update status');
    }
  }
  if (view === 'emr' && can(['admin', 'doctor'])) actions += button('prescription', 'Add prescription') + button('lab-order', 'Add lab order');
  if (view === 'lab') { if (can(['admin', 'lab_technician'])) actions += button('collect', 'Collect sample') + button('result', 'Enter result'); if (can(['admin', 'doctor', 'lab_technician'])) actions += button('cancel', 'Cancel order'); }
  if (view === 'pharmacy' && can(['admin', 'pharmacist'])) actions += button('restock', 'Add stock');
  if (view === 'billing' && can(['admin', 'receptionist'])) actions += button('payment', 'Record payment') + button('cancel', 'Cancel invoice');
  if (view === 'notifications') { actions += button('read', 'Mark as read'); if (can(['admin', 'receptionist'])) actions += button('retry', 'Retry delivery'); }
  return `<div class="record-actions">${actions}</div>`;
}
async function viewRecord(index) {
  const view = state.view;
  const row = state.rows[index];
  openDialog('Record details', `<div class="dialog-body">${details(row)}${rowActions(row, index)}</div>`);
  // Fresh details make persisted state visible after every action.
  if (['dispenses', 'tests'].includes(view)) return;
  try {
    const response = await api(`${configs[view].endpoint}/${encodeURIComponent(row._id)}`);
    if (!$('#dialog').open || state.view !== view) return;
    const fresh = Object.values(response.data || {})[0];
    if (fresh && fresh._id === row._id && $('#dialog .record-actions')?.querySelector('[data-index]')?.dataset.index === String(index)) {
      state.rows[index] = fresh;
      $('#dialog .dialog-body').innerHTML = `${details(fresh)}${rowActions(fresh, index)}`;
    }
  } catch (error) { toast(error.message); }
}
function editRecord(row) {
  const fields = configs[state.view].fields;
  const initial = {};
  for (const f of fields) {
    let value = row[f.name];
    if (f.type === 'date' && value) value = new Date(value).toISOString().slice(0, 10);
    if (f.type === 'csv' && Array.isArray(value)) value = value.join(', ');
    initial[f.name] = f.type === 'group' && value ? Object.fromEntries(f.fields.map(child => [child.name, child.type === 'date' && value[child.name] ? new Date(value[child.name]).toISOString().slice(0, 10) : value[child.name]])) : value;
  }
  formDialog('Edit details', fields, `${configs[state.view].endpoint}/${encodeURIComponent(row._id)}`, 'PUT', initial);
}
function openAction(action, index) {
  const row = state.rows[index];
  const base = `${configs[state.view].endpoint}/${encodeURIComponent(row._id)}`;
  if (action === 'edit') return editRecord(row);
  if (action === 'prescription') return formDialog('Add prescription', [required('medicine', 'Medication'), field('dosage', 'Dosage'), field('frequency', 'Frequency'), field('duration', 'Duration'), note], `${base}/prescriptions`);
  if (action === 'lab-order') return formDialog('Add lab order', [required('testName', 'Test name')], `${base}/lab-orders`);
  if (action === 'availability') return formDialog('Update availability', [required('availability', 'Weekly schedule', 'repeater', { fields: [required('day', 'Day', 'select', { options: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] }), required('startTime', 'Start time', 'time'), required('endTime', 'End time', 'time'), required('isAvailable', 'Availability', 'select', { options: [['true', 'Available'], ['false', 'Unavailable']], value: 'true', valueType: 'boolean' })] })], `${base}/availability`, 'PUT', { availability: row.availability });
  if (action === 'reschedule') return formDialog('Reschedule visit', [required('date', 'Visit date', 'date'), required('startTime', 'Start time', 'time'), required('endTime', 'End time', 'time')], `${base}/reschedule`, 'PUT', { date: new Date(row.date).toISOString().slice(0, 10), startTime: row.startTime, endTime: row.endTime });
  if (action === 'status') return formDialog('Update visit status', [required('status', 'Status', 'select', { options: ['completed', 'no_show', 'scheduled'] }), note], `${base}/status`, 'PUT');
  if (action === 'result') return formDialog('Enter lab result', [required('result', 'Result', 'textarea'), field('resultNotes', 'Result notes', 'textarea')], `${base}/result`, 'PUT');
  if (action === 'restock') return formDialog('Add medication stock', [required('quantity', 'Quantity to add', 'number', { min: 1, step: 1 })], `${base}/add-stock`, 'PUT');
  if (action === 'payment') return formDialog('Record payment', [required('amount', 'Payment amount', 'number', { min: 0.01 }), required('method', 'Payment method', 'select', { options: ['cash', 'card', 'upi', 'insurance'], value: 'cash' }), field('reference', 'Payment reference')], `${base}/payments`);
  if (action === 'history') {
    $('#dialog').close();
    if (location.hash !== '#emr') { location.hash = 'emr'; pendingHistory = row._id; } else { state.filters = { patientId: row._id, history: 'yes' }; renderList(); }
    return;
  }
  const destructive = ['cancel', 'delete'].includes(action);
  const title = ({ cancel: 'Confirm cancellation', delete: 'Deactivate record', collect: 'Collect sample', read: 'Mark notification as read', retry: 'Retry delivery' })[action];
  const suffix = action === 'delete' ? '' : `/${action}`;
  state.form = { fields: [], endpoint: base + suffix, method: action === 'delete' ? 'DELETE' : 'PUT' };
  openDialog(title, `<form id="record-form" novalidate><div class="dialog-body"><div id="form-error" class="error" role="alert" hidden></div><p>${destructive ? 'Confirm this change to the selected record.' : 'Apply this update to the selected record?'} The saved result will be available in the directory.</p></div><footer class="dialog-footer">${actionButton('close', 'Back', '', 'secondary')}<button type="submit" class="button ${destructive ? 'danger' : ''}">Confirm</button></footer></form>`);
}
let pendingHistory;
window.addEventListener('hashchange', () => {
  route();
  if (pendingHistory && state.session) { state.filters = { patientId: pendingHistory, history: 'yes' }; pendingHistory = null; renderList(); }
});
document.addEventListener('click', async event => {
  const target = event.target.closest('[data-action]');
  if (!target || target.disabled) return;
  const action = target.dataset.action;
  if (action === 'patient-profile') return openPatientChart(target.dataset.id);
  if (action === 'chart-book') return beginPatientAction('appointments');
  if (action === 'chart-record') return beginPatientAction('emr');
  if (action.startsWith('auth-')) return renderAuth(action.slice(5));
  if (action === 'home') { location.hash = 'overview'; shell(); return route(); }
  if (action === 'close') return closeWorkspaceDialog();
  if (action === 'discard-changes') return closeWorkspaceDialog(true);
  if (action === 'keep-editing') { $('#record-form .unsaved-warning').hidden = true; return; }
  if (action === 'menu') { const open = $('#sidebar').classList.toggle('open'); target.setAttribute('aria-expanded', String(open)); return; }
  if (action === 'refresh') return refreshView();
  if (action === 'clear-filters') { state.page = 1; state.filters = {}; return renderList(); }
  if (action === 'previous' || action === 'next') { state.page += action === 'next' ? 1 : -1; return renderList(); }
  if (action === 'create') { const config = configs[state.view]; return formDialog(config.create, config.fields, config.endpoint); }
  if (action === 'view') return viewRecord(Number(target.dataset.index));
  if (action === 'add-row') { $('#record-form').dataset.dirty = 'true'; const f = state.form.fields.find(item => item.name === target.dataset.field); target.closest('.repeater').querySelector('.repeat-rows').insertAdjacentHTML('beforeend', repeatRow(f)); return; }
  if (action === 'remove-row') { $('#record-form').dataset.dirty = 'true'; const parent = target.closest('.repeat-rows'); if (parent.children.length > 1) target.closest('.repeat-row').remove(); else toast('Keep at least one item.'); return; }
  if (action === 'account') {
    try { const response = await api('/auth/profile'); openDialog('Account profile', `<div class="dialog-body">${details(response.data.user)}<div class="record-actions">${actionButton('change-password', 'Change password', '', 'secondary')}</div></div>`); } catch (error) { toast(error.message); }
    return;
  }
  if (action === 'change-password') return formDialog('Change password', [required('currentPassword', 'Current password', 'password'), required('newPassword', 'New password', 'password', { minLength: 6 })], '/auth/change-password');
  if (action === 'logout') {
    target.disabled = true;
    try { await api('/auth/logout', { method: 'POST', body: {} }); } catch { /* End the local session even when the auth service is offline. */ }
    storeSession(null); state.refs = {}; $('#dialog').close(); location.hash = 'overview'; shell(); route(); return;
  }
  if (target.dataset.index !== undefined) openAction(action, Number(target.dataset.index));
});
document.addEventListener('change', event => {
  if (event.target.id === 'page-size') { state.limit = Number(event.target.value); state.page = 1; renderList(); }
  if (event.target.name === 'testId') { const test = state.refs.tests?.find(item => item._id === event.target.value); const nameInput = $('#record-form [name="testName"]'); if (test && nameInput) nameInput.value = test.name; }
});
document.addEventListener('submit', async event => {
  if (!['auth-form', 'record-form', 'filters', 'quick-search'].includes(event.target.id)) return;
  event.preventDefault();
  const form = event.target;
  if (form.id === 'quick-search') return navigateWorkspace('patients', { search: form.elements.search.value });
  if (form.id === 'filters') { state.filters = Object.fromEntries(new FormData(form)); state.page = 1; return renderList(); }
  if (form.id === 'record-form' && !validateRecordForm(form)) return;
  const submit = form.querySelector('[type="submit"]');
  form.dataset.saving = 'true';
  const label = submit.textContent; submit.disabled = true; submit.textContent = 'Please wait…';
  const errorBox = form.querySelector('.error'); errorBox.hidden = true;
  try {
    if (form.id === 'auth-form') {
      const mode = form.dataset.mode;
      const body = Object.fromEntries(new FormData(form));
      const endpoint = { login: 'login', register: 'register', forgot: 'forgot-password', reset: 'reset-password' }[mode];
      const response = await api(`/auth/${endpoint}`, { method: 'POST', body });
      if (mode === 'forgot') {
        renderAuth('reset');
        if (response.resetToken) $('#auth-form [name="token"]').value = response.resetToken;
        toast(response.message || 'Password reset requested.');
      } else if (mode === 'reset') { renderAuth(); toast('Password updated. You can sign in now.'); }
      else { storeSession(response.data); shell(); route(); }
    } else {
      const current = state.form;
      const body = serialize(current.fields, form);
      const response = await api(current.endpoint, { method: current.method, body });
      state.refs = {};
      $('#dialog').close(); toast(savedMessage(current, response));
      refreshView();
      if (current.patientId) openPatientChart(current.patientId);
    }
  } catch (error) { if (errorBox.isConnected) { errorBox.textContent = `${error.message}${error.requestId ? ` (Reference: ${error.requestId})` : ''}`; errorBox.hidden = false; if (form.id === 'record-form') serverFormErrors(form, error.fields); } else toast(error.message); }
  finally { form.dataset.saving = 'false'; if (submit.isConnected) { submit.disabled = false; submit.textContent = label; } }
});
async function initializeWorkspace() {
  try {
    const { data } = await api('/workspace');
    if (data.labMode) {
      // This is the shared training identity; the gateway authenticates API calls.
      state.session = { user: data.user, labMode: true };
      state.refs = {};
      shell();
      route();
    }
  } catch (error) {
    toast(error.message);
  }
}
route();
initializeWorkspace();
