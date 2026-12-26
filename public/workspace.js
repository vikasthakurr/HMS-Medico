'use strict';

const referenceLoads = new Map();
const referenceNames = { patients: 'patients', doctors: 'care team', tests: 'lab tests', drugs: 'medications' };
const patientSections = [['summary', 'Overview'], ['history', 'Visit history'], ['appointments', 'Appointments'], ['lab', 'Lab results'], ['dispenses', 'Medications'], ['billing', 'Billing']];
let chartSequence = 0;

function avatarClass(name) {
  return `avatar-tone-${[...String(name || '')].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 6}`;
}
function initials(name) {
  return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toUpperCase();
}
function recordLabel(row, ref) {
  const name = fullName(row);
  if (ref === 'patients') return `${name} · ${row.phone || shortId(row._id)}`;
  if (ref === 'doctors') return `${name} · ${row.specialization || row.staffType || 'Care team'}`;
  if (ref === 'tests') return `${name}${row.code ? ` · ${row.code}` : ''}`;
  return `${name}${row.brand ? ` · ${row.brand}` : ''}`;
}
function recordPicker(f, value, prefix) {
  const selected = state.refs[f.ref]?.find(row => row._id === value);
  const id = `${prefix}${f.name}`;
  return `<div class="record-picker" data-ref="${esc(f.ref)}"><input type="hidden" name="${esc(f.name)}" value="${esc(value)}" data-reference-id><div class="picker-input">${icon('search')}<input type="text" id="${esc(id)}" value="${selected ? esc(recordLabel(selected, f.ref)) : ''}" placeholder="Search ${esc(referenceNames[f.ref])}…" autocomplete="off" aria-label="${esc(f.label)}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${esc(id)}-options" data-reference-query ${f.required ? 'required' : ''}><button type="button" class="picker-clear" data-picker-clear aria-label="Clear ${esc(f.label)}">×</button></div><div class="picker-options" id="${esc(id)}-options" role="listbox" aria-label="${esc(f.label)} suggestions" hidden></div></div>`;
}
async function referenceRecords(ref) {
  if (state.refs[ref]) return state.refs[ref];
  if (!referenceLoads.has(ref)) {
    const cfg = configs[ref === 'drugs' ? 'pharmacy' : ref];
    referenceLoads.set(ref, api(`${cfg.endpoint}?limit=100`).then(response => {
      state.refs[ref] = response.data?.[cfg.key] || [];
      return state.refs[ref];
    }).finally(() => referenceLoads.delete(ref)));
  }
  return referenceLoads.get(ref);
}
async function updatePicker(picker, show = false) {
  const query = picker.querySelector('[data-reference-query]');
  const hidden = picker.querySelector('[data-reference-id]');
  const options = picker.querySelector('.picker-options');
  if (show) { options.hidden = false; options.innerHTML = '<div class="picker-hint">Loading suggestions…</div>'; query.setAttribute('aria-expanded', 'true'); }
  try {
    const rows = await referenceRecords(picker.dataset.ref);
    if (!picker.isConnected) return;
    const selected = rows.find(row => row._id === hidden.value);
    if (selected && !query.value) query.value = recordLabel(selected, picker.dataset.ref);
    if (!show) return;
    const term = hidden.value && selected ? '' : query.value.toLocaleLowerCase();
    const matches = rows.filter(row => (picker.dataset.ref !== 'doctors' || !row.staffType || row.staffType === 'doctor') && `${recordLabel(row, picker.dataset.ref)} ${row.email || ''} ${row._id}`.toLocaleLowerCase().includes(term));
    options.innerHTML = matches.slice(0, 12).map(row => `<button type="button" class="picker-option" role="option" aria-selected="${row._id === hidden.value}" data-pick-id="${esc(row._id)}"><span class="avatar ${avatarClass(fullName(row))}">${esc(initials(fullName(row)))}</span><span><strong>${esc(fullName(row))}</strong><small>${esc(picker.dataset.ref === 'patients' ? row.phone || row.email || 'Patient record' : row.specialization || row.category || row.code || row.brand || 'Available record')}</small></span></button>`).join('') || '<div class="picker-hint">No matching records. Try a different name.</div>';
  } catch (error) {
    if (picker.isConnected && show) options.innerHTML = `<div class="picker-hint">${esc(error.message)}</div>`;
  }
}
async function hydrateRecordPickers(root) {
  if (!root?.querySelectorAll) return;
  await Promise.all([...root.querySelectorAll('.record-picker')].map(picker => updatePicker(picker)));
}
function closePickers(except) {
  document.querySelectorAll('.record-picker').forEach(picker => {
    if (picker === except) return;
    picker.querySelector('.picker-options').hidden = true;
    picker.querySelector('[data-reference-query]').setAttribute('aria-expanded', 'false');
  });
}
function navigateWorkspace(view, filters = {}) {
  $('#dialog').close();
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== undefined && value !== ''));
  const next = `#${view}${query.size ? `?${query}` : ''}`;
  if (location.hash === next) route();
  else location.hash = next;
}
function patientAge(value) {
  if (!value || Number.isNaN(new Date(value).getTime())) return 'Age not recorded';
  const birth = new Date(value), now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  if (now.getMonth() < birth.getMonth() || now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate()) age--;
  return `${age} years`;
}
function infoPair(label, value) {
  return `<div class="info-pair"><span>${esc(label)}</span><strong>${esc(value || 'Not recorded')}</strong></div>`;
}
function pills(values, fallback = 'None recorded', warning = false) {
  return values?.length ? values.map(value => `<span class="clinical-pill ${warning ? 'warning' : ''}">${esc(value)}</span>`).join('') : `<span class="muted">${fallback}</span>`;
}
function patientCareActions() {
  return `<section class="care-actions" aria-label="Next steps"><span class="detail-label">Next step of care</span><div>${[['lab', 'Order a test', ['admin', 'doctor', 'lab_technician']], ['prescribe', 'Prescribe medication', ['admin', 'doctor']], ['billing', 'Create invoice', ['admin', 'receptionist']], ['dispenses', 'Dispense medication', ['admin', 'pharmacist']]].filter(([, , roles]) => can(roles)).map(([view, label]) => `<button type="button" class="button secondary small" data-patient-action="${view}">${label}</button>`).join('')}</div></section>`;
}
function patientSummary(patient) {
  const address = patient.address || {}, contact = patient.emergencyContact || {}, insurance = patient.insurance || {};
  return `${patientCareActions()}<div class="chart-grid"><section class="chart-card"><h3>${icon('patients')}Patient information</h3>${infoPair('Date of birth', date(patient.dateOfBirth))}${infoPair('Phone', patient.phone)}${infoPair('Email', patient.email)}${infoPair('Address', [address.street, address.city, address.state, address.zipCode, address.country].filter(Boolean).join(', '))}</section><section class="chart-card"><h3>${icon('doctors')}Emergency contact</h3>${infoPair('Contact', contact.name)}${infoPair('Relationship', contact.relation)}${infoPair('Phone', contact.phone)}<h3 class="chart-subheading">Insurance</h3>${infoPair('Provider', insurance.provider)}${infoPair('Policy', insurance.policyNumber)}${infoPair('Valid until', insurance.validTill ? date(insurance.validTill) : '')}</section><section class="chart-card wide"><h3>${icon('emr')}Clinical background</h3><div class="clinical-background"><div><span class="detail-label">Allergies</span><div class="pill-list">${pills(patient.allergies, 'No allergies recorded', true)}</div></div><div><span class="detail-label">Chronic conditions</span><div class="pill-list">${pills(patient.chronicConditions)}</div></div></div></section></div>`;
}
function encounterCard(record) {
  const vitals = Object.entries(record.vitals || {}).filter(([, value]) => value);
  return `<article class="encounter"><div class="encounter-dot" aria-hidden="true"></div><div class="encounter-heading"><div><span class="eyebrow">${esc(date(record.visitDate))}</span><h3>${esc(record.diagnosis || 'Consultation')}</h3><p>${esc(record.doctorName || 'Care team')}</p></div>${record.followUpDate ? `<span class="badge">Follow-up ${esc(date(record.followUpDate))}</span>` : ''}</div>${record.symptoms?.length ? `<div class="pill-list">${pills(record.symptoms)}</div>` : ''}${vitals.length ? `<div class="vitals-grid">${vitals.map(([key, value]) => `<div><span>${esc(key.replace(/([A-Z])/g, ' $1'))}</span><strong>${esc(value)}</strong></div>`).join('')}</div>` : ''}${record.notes ? `<p class="encounter-notes">${esc(record.notes)}</p>` : ''}<div class="encounter-bottom"><section><h4>Prescriptions</h4>${record.prescriptions?.length ? record.prescriptions.map(item => `<p><strong>${esc(item.medicine)}</strong><small>${esc([item.dosage, item.frequency, item.duration].filter(Boolean).join(' · '))}</small></p>`).join('') : '<p class="muted">No prescriptions</p>'}</section><section><h4>Lab orders</h4>${record.labOrders?.length ? record.labOrders.map(item => `<p><strong>${esc(item.testName)}</strong> ${badge(item.status)}${item.result ? `<small>${esc(item.result)}</small>` : ''}</p>`).join('') : '<p class="muted">No lab orders</p>'}</section></div></article>`;
}
function patientTabContent(tab, rows) {
  if (!rows.length) return `<div class="chart-empty">${icon(tab === 'history' ? 'emr' : tab)}<h3>No ${esc(tab === 'history' ? 'visits' : tab === 'dispenses' ? 'dispensed medications' : tab === 'lab' ? 'lab orders' : tab === 'billing' ? 'invoices' : 'appointments')} yet</h3><p>Related records will appear here as this patient's care progresses.</p></div>`;
  if (tab === 'history') return `<div class="encounter-timeline">${rows.map(encounterCard).join('')}</div>`;
  if (tab === 'appointments') return `<div class="chart-list">${rows.map(row => `<article class="chart-list-row"><span class="date-tile"><strong>${esc(new Date(row.date).getDate())}</strong><small>${esc(new Date(row.date).toLocaleDateString(undefined, { month: 'short' }))}</small></span><div class="chart-list-main"><h3>${esc(row.reason || 'Consultation')}</h3><p>${esc(row.doctorName || 'Care team')} · ${esc(row.startTime)}–${esc(row.endTime)}</p></div>${appointmentBadge(row)}</article>`).join('')}</div>`;
  if (tab === 'lab') return `<div class="chart-list">${rows.map(row => `<article class="chart-list-row"><span class="list-symbol">${icon('lab')}</span><div class="chart-list-main"><h3>${esc(row.testName)}</h3><p>${esc(date(row.createdAt))}${row.result ? ` · ${esc(row.result)}` : ' · Awaiting result'}</p>${row.resultNotes ? `<small>${esc(row.resultNotes)}</small>` : ''}</div>${badge(row.status)}</article>`).join('')}</div>`;
  if (tab === 'dispenses') return `<div class="chart-list">${rows.map(row => `<article class="chart-list-row"><span class="list-symbol">${icon('pharmacy')}</span><div class="chart-list-main"><h3>${esc(date(row.createdAt))}</h3>${(row.items || []).map(item => `<p>${esc(item.drugName || 'Medication')} <strong>× ${esc(item.quantity)}</strong></p>`).join('')}</div><strong>${amount(row.totalAmount)}</strong></article>`).join('')}</div>`;
  return `<div class="chart-list">${rows.map(row => `<article class="chart-list-row"><span class="list-symbol">${icon('billing')}</span><div class="chart-list-main"><h3>Invoice ${esc(shortId(row._id))}</h3><p>${esc(date(row.createdAt))} · ${esc(row.items?.length || 0)} line items</p></div><div class="chart-money"><strong>${amount(row.totalAmount)}</strong><small>Balance ${amount(row.balance)}</small></div>${badge(row.status)}</article>`).join('')}</div>`;
}
async function openPatientChart(id) {
  openDialog('Patient chart', '<div class="dialog-body skeleton">Opening patient chart…</div>');
  const request = ++chartSequence;
  $('#dialog').classList.add('patient-chart');
  try {
    const response = await api(`/patients/${encodeURIComponent(id)}`);
    if (request !== chartSequence || !$('#dialog').open) return;
    const patient = response.data.patient;
    state.profile = { patient, request };
    $('#dialog').innerHTML = `<header class="chart-header"><div class="chart-identity"><span class="avatar ${avatarClass(fullName(patient))}">${esc(initials(fullName(patient)))}</span><div><div class="eyebrow">Patient chart · ${esc(shortId(patient._id))}</div><h2 id="dialog-title">${esc(fullName(patient))}</h2><p>${esc(patientAge(patient.dateOfBirth))} · ${esc(patient.gender || 'Gender not recorded')} ${patient.bloodGroup ? `<span class="blood-type">${esc(patient.bloodGroup)}</span>` : ''}</p></div></div><button type="button" class="icon-button" data-action="close" aria-label="Close patient chart">${icon('close')}</button></header><div class="chart-alerts">${pills(patient.allergies, 'No allergies recorded', true)}</div><nav class="chart-tabs" role="tablist" aria-label="Patient chart sections">${patientSections.map(([key, label]) => `<button type="button" role="tab" id="chart-tab-${key}" aria-controls="chart-content" aria-selected="${key === 'summary'}" tabindex="${key === 'summary' ? 0 : -1}" data-profile-tab="${key}">${label}</button>`).join('')}</nav><div id="chart-content" class="chart-content" role="tabpanel" aria-labelledby="chart-tab-summary">${patientSummary(patient)}</div><footer class="chart-footer"><span>Everything you need for the next step of care.</span><div>${can(['admin', 'doctor']) ? actionButton('chart-record', 'New visit record', '', 'secondary small') : ''}${actionButton('chart-book', 'Book a visit', '', 'small')}</div></footer>`;
  } catch (error) {
    if (request === chartSequence && $('#dialog').open) $('#dialog').innerHTML = `<header class="dialog-head"><h2 id="dialog-title">Patient chart</h2>${actionButton('close', 'Close', '', 'secondary small')}</header><div class="dialog-body"><div class="error" role="alert">${esc(error.message)}</div></div>`;
  }
}
async function changePatientTab(tab) {
  const profile = state.profile;
  if (!profile) return;
  const sequence = ++chartSequence;
  const panel = $('#chart-content');
  if (!panel) return;
  document.querySelectorAll('[data-profile-tab]').forEach(button => { const selected = button.dataset.profileTab === tab; button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1; });
  panel.setAttribute('aria-labelledby', `chart-tab-${tab}`);
  if (tab === 'summary') { panel.innerHTML = patientSummary(profile.patient); return; }
  const id = encodeURIComponent(profile.patient._id);
  const endpoints = { history: `/emr/patient/${id}`, appointments: `/appointments?patientId=${id}&limit=100`, lab: `/lab/orders?patientId=${id}&limit=100`, dispenses: `/pharmacy/dispense?patientId=${id}&limit=100`, billing: `/billing?patientId=${id}&limit=100` };
  const keys = { history: 'records', appointments: 'appointments', lab: 'orders', dispenses: 'dispenses', billing: 'invoices' };
  panel.innerHTML = '<div class="skeleton">Loading care records…</div>';
  try {
    const { data } = await api(endpoints[tab]);
    if (sequence !== chartSequence || !panel.isConnected) return;
    panel.innerHTML = `${patientTabContent(tab, data[keys[tab]] || [])}<div class="chart-section-footer"><button type="button" class="button secondary small" data-chart-open="${tab === 'history' ? 'emr' : tab}">Open ${esc(tab === 'history' ? 'medical records' : tab === 'dispenses' ? 'dispensing' : tab === 'lab' ? 'laboratory' : tab)}</button></div>`;
  } catch (error) {
    if (sequence === chartSequence && panel.isConnected) panel.innerHTML = `<div class="error" role="alert">${esc(error.message)}</div><button type="button" class="button secondary small" data-profile-tab="${esc(tab)}">Try again</button>`;
  }
}
async function beginPatientAction(view) {
  const patient = state.profile.patient;
  const sequence = chartSequence;
  try { await referenceRecords('patients'); } catch { /* The selected patient is still available for this form. */ }
  if (sequence !== chartSequence || !$('#dialog').open) return;
  state.refs.patients = [...(state.refs.patients || []).filter(row => row._id !== patient._id), patient];
  if (view === 'prescribe') return choosePrescriptionVisit(patient);
  const cfg = configs[view];
  formDialog(cfg.create, cfg.fields, cfg.endpoint, 'POST', { patientId: patient._id });
  state.form.patientId = patient._id;
}

async function choosePrescriptionVisit(patient) {
  openDialog('Choose a visit for the prescription', '<div class="dialog-body skeleton">Loading visit records…</div>');
  const sequence = chartSequence;
  try {
    const { data } = await api(`/emr/patient/${encodeURIComponent(patient._id)}`);
    if (sequence !== chartSequence || !$('#dialog').open) return;
    state.prescriptionVisits = data.records || [];
    $('#dialog .dialog-body').classList.remove('skeleton');
    $('#dialog .dialog-body').innerHTML = `<p class="subtitle">Select the visit to attach medication to ${esc(fullName(patient))}'s clinical record.</p>${state.prescriptionVisits.length ? `<div class="visit-choices">${state.prescriptionVisits.map((record, index) => `<button type="button" class="visit-choice" data-prescription-visit="${index}"><strong>${esc(record.diagnosis || 'Consultation')}</strong><span>${esc(date(record.visitDate))} · ${esc(record.doctorName || 'Care team')}</span><small>${esc(record.prescriptions?.length || 0)} prescriptions recorded</small></button>`).join('')}</div>` : '<div class="empty"><strong>No visit records yet</strong>Create a visit record before prescribing medication.</div>'}`;
  } catch (error) {
    if (sequence === chartSequence && $('#dialog').open) $('#dialog .dialog-body').innerHTML = `<div class="error" role="alert">${esc(error.message)}</div>`;
  }
}
function markFieldError(control, message) {
  const field = control?.closest('.field');
  if (!field) return;
  control.setAttribute('aria-invalid', 'true');
  let hint = field.querySelector('.field-error');
  if (!hint) { hint = document.createElement('small'); hint.className = 'field-error'; hint.id = `${control.id}-error`; field.append(hint); }
  hint.textContent = message;
  control.setAttribute('aria-describedby', hint.id);
}
function renderFormFields(fields, initial, endpoint) {
  const layouts = {
    '/patients': [['Personal information', ['firstName', 'lastName', 'email', 'phone', 'dateOfBirth', 'gender', 'bloodGroup', 'userId']], ['Clinical background and contacts', null]],
    '/doctors': [['Contact details', ['firstName', 'lastName', 'email', 'phone']], ['Professional details', null]],
    '/appointments': [['Patient and care team', ['patientId', 'doctorId']], ['Visit schedule', null]],
    '/emr': [['Patient and care team', ['patientId', 'doctorId', 'appointmentId']], ['Consultation details', null]],
    '/lab/orders': [['Patient and care team', ['patientId', 'doctorId', 'recordId']], ['Test details', null]],
    '/billing': [['Patient and visit', ['patientId', 'recordId']], ['Charges', null]],
    '/pharmacy/dispense': [['Patient and visit', ['patientId', 'recordId']], ['Medications to dispense', null]]
  };
  const layout = layouts[endpoint];
  if (!layout) return fields.map(f => renderField(f, initial[f.name])).join('');
  return layout.map(([title, names]) => {
    const selected = fields.filter(f => names ? names.includes(f.name) : !layout[0][1].includes(f.name));
    return selected.length ? `<fieldset class="form-section wide"><legend>${esc(title)}</legend><div class="form-grid">${selected.map(f => renderField(f, initial[f.name])).join('')}</div></fieldset>` : '';
  }).join('');
}
function clearFormErrors(form) {
  form.querySelectorAll('.field-error').forEach(node => node.remove());
  form.querySelectorAll('[aria-invalid]').forEach(node => { node.removeAttribute('aria-invalid'); node.removeAttribute('aria-describedby'); });
}
function clearCorrectedField(control) {
  if (!control?.validity?.valid) return;
  control.removeAttribute('aria-invalid'); control.removeAttribute('aria-describedby');
  control.closest('.field')?.querySelector('.field-error')?.remove();
  const form = control.closest('#record-form');
  if (form && !form.querySelector('[aria-invalid="true"]')) form.querySelector('#form-error').hidden = true;
}
function validateRecordForm(form) {
  clearFormErrors(form);
  const invalid = [...form.elements].filter(control => control.willValidate && !control.validity.valid);
  invalid.forEach(control => markFieldError(control, control.validationMessage));
  if (invalid.length) {
    const box = form.querySelector('#form-error');
    box.textContent = 'Please check the highlighted fields.'; box.hidden = false;
    invalid[0].focus();
  }
  return !invalid.length;
}
function serverFormErrors(form, fields = []) {
  for (const issue of fields) {
    let root = form;
    const path = issue.path || [];
    for (let index = 0; index < path.length - 1; index++) {
      const part = path[index];
      const group = [...root.querySelectorAll('[data-group], [data-repeater]')].find(node => node.dataset.group === String(part) || node.dataset.repeater === String(part));
      if (!group) break;
      root = group;
      if (root.dataset.repeater && Number.isInteger(path[index + 1])) root = root.querySelectorAll('.repeat-row')[path[++index]] || root;
    }
    const name = String(path.at(-1));
    let control = [...root.querySelectorAll('[name]')].find(node => node.name === name);
    if (control?.type === 'hidden') control = control.closest('.record-picker')?.querySelector('[data-reference-query]');
    if (control) markFieldError(control, issue.message);
  }
  form.querySelector('[aria-invalid="true"]')?.focus();
}
function closeWorkspaceDialog(discard = false) {
  const form = $('#record-form');
  if (form?.dataset.saving === 'true') return;
  if (!discard && form?.dataset.dirty === 'true') {
    const warning = form.querySelector('.unsaved-warning');
    warning.hidden = false; warning.querySelector('button').focus(); return;
  }
  $('#dialog').close();
}
function workQueue(title, view, rows, render, empty, filters = {}, available = true) {
  const href = `#${view}?${new URLSearchParams(filters)}`;
  return `<section class="panel work-queue"><div class="panel-head"><h2>${esc(title)}</h2><a class="panel-link" href="${esc(href)}">View all</a></div>${!available ? '<div class="empty">This queue is temporarily unavailable. Try refreshing the workspace.</div>' : rows.length ? `<div class="queue-rows">${rows.map(render).join('')}</div>` : `<div class="empty"><strong>${esc(empty)}</strong><a class="panel-link" href="${esc(href)}">Open ${esc(configs[view].title.toLowerCase())}</a></div>`}</section>`;
}
async function loadWorkQueues(sequence) {
  const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const endpoints = [`/appointments?date=${today}&status=scheduled&limit=5`, '/lab/orders?status=ordered&limit=3', '/lab/orders?status=sample_collected&limit=3', '/billing?status=partial&limit=3', '/billing?status=unpaid&limit=3'];
  const responses = await Promise.allSettled(endpoints.map(endpoint => api(endpoint)));
  if (sequence !== state.sequence || !$('#work-queues')) return;
  const data = (index, key) => responses[index].status === 'fulfilled' ? responses[index].value.data?.[key] || [] : [];
  const entry = (row, subtitle, trailing) => `<article class="queue-row"><div>${person(row.patientName, row.patientId)}<small>${esc(subtitle)}</small></div>${trailing}</article>`;
  $('#work-queues').className = 'work-queues';
  $('#work-queues').innerHTML = workQueue("Today's visits", 'appointments', data(0, 'appointments'), row => entry(row, `${row.startTime}–${row.endTime} · ${row.doctorName || 'Care team'}`, badge(row.status)), 'No scheduled visits today', { date: today, status: 'scheduled' }, responses[0].status === 'fulfilled') + workQueue('Pending laboratory work', 'lab', [...data(1, 'orders'), ...data(2, 'orders')], row => entry(row, row.testName, badge(row.status)), 'No pending laboratory work', {}, responses[1].status === 'fulfilled' && responses[2].status === 'fulfilled') + workQueue('Outstanding invoices', 'billing', [...data(3, 'invoices'), ...data(4, 'invoices')], row => entry(row, `Invoice ${shortId(row._id)}`, `<span class="queue-balance">${amount(row.balance)}${badge(row.status)}</span>`), 'No outstanding invoices', {}, responses[3].status === 'fulfilled' && responses[4].status === 'fulfilled');
}
document.addEventListener('input', event => { const form = event.target.closest?.('#record-form'); if (form) { form.dataset.dirty = 'true'; clearCorrectedField(event.target); } });
document.addEventListener('change', event => { const form = event.target.closest?.('#record-form'); if (form) { form.dataset.dirty = 'true'; clearCorrectedField(event.target); } });
document.addEventListener('cancel', event => { if (event.target.id === 'dialog') { event.preventDefault(); closeWorkspaceDialog(); } }, true);
window.addEventListener('beforeunload', event => { if ($('#record-form')?.dataset.dirty === 'true') { event.preventDefault(); event.returnValue = ''; } });

document.addEventListener('focusin', event => {
  if (!event.target.matches?.('[data-reference-query]')) return;
  const picker = event.target.closest('.record-picker');
  closePickers(picker);
  updatePicker(picker, true);
});
document.addEventListener('input', event => {
  if (!event.target.matches?.('[data-reference-query]')) return;
  const picker = event.target.closest('.record-picker');
  picker.querySelector('[data-reference-id]').value = '';
  event.target.setCustomValidity(event.target.value ? 'Choose a record from the suggestions.' : '');
  updatePicker(picker, true);
});
document.addEventListener('click', event => {
  const careAction = event.target.closest('[data-patient-action]');
  if (careAction) return beginPatientAction(careAction.dataset.patientAction);
  const visit = event.target.closest('[data-prescription-visit]');
  if (visit) {
    const record = state.prescriptionVisits?.[Number(visit.dataset.prescriptionVisit)];
    if (record) {
      formDialog('Add prescription', [required('medicine', 'Medication'), field('dosage', 'Dosage'), field('frequency', 'Frequency'), field('duration', 'Duration'), note], `/emr/${encodeURIComponent(record._id)}/prescriptions`);
      state.form.patientId = record.patientId;
    }
    return;
  }
  const picked = event.target.closest('[data-pick-id]');
  if (picked) {
    const picker = picked.closest('.record-picker');
    const row = state.refs[picker.dataset.ref]?.find(item => item._id === picked.dataset.pickId);
    if (!row) return;
    const hidden = picker.querySelector('[data-reference-id]'), query = picker.querySelector('[data-reference-query]');
    const form = picker.closest('#record-form'); if (form) form.dataset.dirty = 'true';
    hidden.value = row._id; query.value = recordLabel(row, picker.dataset.ref); query.setCustomValidity(''); clearCorrectedField(query);
    closePickers();
    if (hidden.name === 'testId') { const testName = $('#record-form [name="testName"]'); if (testName) { testName.value = row.name; clearCorrectedField(testName); } }
    return;
  }
  const clear = event.target.closest('[data-picker-clear]');
  if (clear) {
    const picker = clear.closest('.record-picker');
    const form = picker.closest('#record-form'); if (form) form.dataset.dirty = 'true';
    picker.querySelector('[data-reference-id]').value = '';
    const input = picker.querySelector('[data-reference-query]'); input.value = ''; input.setCustomValidity(''); input.focus(); updatePicker(picker, true); return;
  }
  if (!event.target.closest('.record-picker')) closePickers();
  const tab = event.target.closest('[data-profile-tab]');
  if (tab) { changePatientTab(tab.dataset.profileTab); return; }
  const link = event.target.closest('[data-chart-open]');
  if (link) navigateWorkspace(link.dataset.chartOpen, { patientId: state.profile.patient._id, ...(link.dataset.chartOpen === 'emr' && { history: 'yes' }) });
});
document.addEventListener('keydown', event => {
  const picker = event.target.closest?.('.record-picker');
  if (picker) {
    if (event.key === 'Escape') { closePickers(); event.stopPropagation(); event.preventDefault(); }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const options = [...picker.querySelectorAll('[data-pick-id]')];
      if (!options.length) return;
      event.preventDefault();
      const index = options.indexOf(document.activeElement);
      options[(index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length].focus();
    }
  }
  if (event.target.matches?.('[data-profile-tab]') && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault();
    const tabs = [...document.querySelectorAll('[data-profile-tab]')];
    const index = tabs.indexOf(event.target);
    const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    next.focus(); changePatientTab(next.dataset.profileTab);
  }
});
