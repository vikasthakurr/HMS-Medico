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
function patientSummary(patient) {
  const address = patient.address || {}, contact = patient.emergencyContact || {}, insurance = patient.insurance || {};
  return `<div class="chart-grid"><section class="chart-card"><h3>${icon('patients')}Patient information</h3>${infoPair('Date of birth', date(patient.dateOfBirth))}${infoPair('Phone', patient.phone)}${infoPair('Email', patient.email)}${infoPair('Address', [address.street, address.city, address.state, address.zipCode, address.country].filter(Boolean).join(', '))}</section><section class="chart-card"><h3>${icon('doctors')}Emergency contact</h3>${infoPair('Contact', contact.name)}${infoPair('Relationship', contact.relation)}${infoPair('Phone', contact.phone)}<h3 class="chart-subheading">Insurance</h3>${infoPair('Provider', insurance.provider)}${infoPair('Policy', insurance.policyNumber)}${infoPair('Valid until', insurance.validTill ? date(insurance.validTill) : '')}</section><section class="chart-card wide"><h3>${icon('emr')}Clinical background</h3><div class="clinical-background"><div><span class="detail-label">Allergies</span><div class="pill-list">${pills(patient.allergies, 'No allergies recorded', true)}</div></div><div><span class="detail-label">Chronic conditions</span><div class="pill-list">${pills(patient.chronicConditions)}</div></div></div></section></div>`;
}
function encounterCard(record) {
  const vitals = Object.entries(record.vitals || {}).filter(([, value]) => value);
  return `<article class="encounter"><div class="encounter-dot" aria-hidden="true"></div><div class="encounter-heading"><div><span class="eyebrow">${esc(date(record.visitDate))}</span><h3>${esc(record.diagnosis || 'Consultation')}</h3><p>${esc(record.doctorName || 'Care team')}</p></div>${record.followUpDate ? `<span class="badge">Follow-up ${esc(date(record.followUpDate))}</span>` : ''}</div>${record.symptoms?.length ? `<div class="pill-list">${pills(record.symptoms)}</div>` : ''}${vitals.length ? `<div class="vitals-grid">${vitals.map(([key, value]) => `<div><span>${esc(key.replace(/([A-Z])/g, ' $1'))}</span><strong>${esc(value)}</strong></div>`).join('')}</div>` : ''}${record.notes ? `<p class="encounter-notes">${esc(record.notes)}</p>` : ''}<div class="encounter-bottom"><section><h4>Prescriptions</h4>${record.prescriptions?.length ? record.prescriptions.map(item => `<p><strong>${esc(item.medicine)}</strong><small>${esc([item.dosage, item.frequency, item.duration].filter(Boolean).join(' · '))}</small></p>`).join('') : '<p class="muted">No prescriptions</p>'}</section><section><h4>Lab orders</h4>${record.labOrders?.length ? record.labOrders.map(item => `<p><strong>${esc(item.testName)}</strong> ${badge(item.status)}${item.result ? `<small>${esc(item.result)}</small>` : ''}</p>`).join('') : '<p class="muted">No lab orders</p>'}</section></div></article>`;
}
function patientTabContent(tab, rows) {
  if (!rows.length) return `<div class="chart-empty">${icon(tab === 'history' ? 'emr' : tab)}<h3>No ${esc(tab === 'history' ? 'visits' : tab === 'dispenses' ? 'dispensed medications' : tab === 'lab' ? 'lab orders' : tab === 'billing' ? 'invoices' : 'appointments')} yet</h3><p>Related records will appear here as this patient's care progresses.</p></div>`;
  if (tab === 'history') return `<div class="encounter-timeline">${rows.map(encounterCard).join('')}</div>`;
  if (tab === 'appointments') return `<div class="chart-list">${rows.map(row => `<article class="chart-list-row"><span class="date-tile"><strong>${esc(new Date(row.date).getDate())}</strong><small>${esc(new Date(row.date).toLocaleDateString(undefined, { month: 'short' }))}</small></span><div class="chart-list-main"><h3>${esc(row.reason || 'Consultation')}</h3><p>${esc(row.doctorName || 'Care team')} · ${esc(row.startTime)}–${esc(row.endTime)}</p></div>${badge(row.status)}</article>`).join('')}</div>`;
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
    $('#dialog').innerHTML = `<header class="chart-header"><div class="chart-identity"><span class="avatar ${avatarClass(fullName(patient))}">${esc(initials(fullName(patient)))}</span><div><div class="eyebrow">PATIENT CHART · ${esc(shortId(patient._id))}</div><h2 id="dialog-title">${esc(fullName(patient))}</h2><p>${esc(patientAge(patient.dateOfBirth))} · ${esc(patient.gender || 'Gender not recorded')} ${patient.bloodGroup ? `<span class="blood-type">${esc(patient.bloodGroup)}</span>` : ''}</p></div></div><button type="button" class="icon-button" data-action="close" aria-label="Close patient chart">${icon('close')}</button></header><div class="chart-alerts">${pills(patient.allergies, 'No allergies recorded', true)}</div><nav class="chart-tabs" role="tablist" aria-label="Patient chart sections">${patientSections.map(([key, label]) => `<button type="button" role="tab" id="chart-tab-${key}" aria-controls="chart-content" aria-selected="${key === 'summary'}" tabindex="${key === 'summary' ? 0 : -1}" data-profile-tab="${key}">${label}</button>`).join('')}</nav><div id="chart-content" class="chart-content" role="tabpanel" aria-labelledby="chart-tab-summary">${patientSummary(patient)}</div><footer class="chart-footer"><span>Everything you need for the next step of care.</span><div>${can(['admin', 'doctor']) ? actionButton('chart-record', 'New visit record', '', 'secondary small') : ''}${actionButton('chart-book', 'Book a visit', '', 'small')}</div></footer>`;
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
  formDialog(view === 'appointments' ? 'Book appointment' : 'Create visit record', configs[view].fields, configs[view].endpoint, 'POST', { patientId: patient._id });
}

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
  const picked = event.target.closest('[data-pick-id]');
  if (picked) {
    const picker = picked.closest('.record-picker');
    const row = state.refs[picker.dataset.ref]?.find(item => item._id === picked.dataset.pickId);
    if (!row) return;
    const hidden = picker.querySelector('[data-reference-id]'), query = picker.querySelector('[data-reference-query]');
    hidden.value = row._id; query.value = recordLabel(row, picker.dataset.ref); query.setCustomValidity('');
    closePickers();
    if (hidden.name === 'testId') { const testName = $('#record-form [name="testName"]'); if (testName) testName.value = row.name; }
    return;
  }
  const clear = event.target.closest('[data-picker-clear]');
  if (clear) {
    const picker = clear.closest('.record-picker');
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
