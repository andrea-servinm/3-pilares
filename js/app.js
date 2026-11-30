// -----------------------------------------------------------
// 2. UTILIDADES DE FECHA Y ESTADO EN LOCALSTORAGE
// -----------------------------------------------------------
let STORAGE_KEY = 'mi_seguimiento_diario_v1';
let WATER_CAP_ML = 2500;
const WEEK_DAYS = [
  { value: 1, label: 'L' },
  { value: 2, label: 'M' },
  { value: 3, label: 'Mi' },
  { value: 4, label: 'J' },
  { value: 5, label: 'V' },
  { value: 6, label: 'S' },
  { value: 7, label: 'D' }
];

function getLocalDateKey(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isFutureDate(dateKey, todayKey = getLocalDateKey()) {
  return dateKey > todayKey;
}

function formatDisplayDate(dateObj = new Date()) {
  return dateObj.toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });
}

function formatHealthRecordDate(dateKey) {
  const [year, month, day] = dateKey.split('-');
  return year && month && day ? `${day}/${month}/${year}` : dateKey;
}

function formatActivityLoggedTime(timestamp) {
  if (!timestamp) return 'Hora no registrada';
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime())
    ? 'Hora no registrada'
    : date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function getActivityDurationSeconds(entry) {
  if (!entry.startedAt || !entry.finishedAt) return null;
  const durationMs = Date.parse(entry.finishedAt) - Date.parse(entry.startedAt);
  return Number.isFinite(durationMs) && durationMs >= 0
    ? Math.round(durationMs / 1000)
    : null;
}

function formatActivityDuration(totalSeconds) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map(value => String(value).padStart(2, '0')).join(':');
}

function buildActivityHistory(activityLog, routines, history = [], seedTimes = new Map()) {
  const existingEntries = new Map();
  (Array.isArray(history) ? history : []).forEach(entry => {
    if (entry?.date && entry.routineId) {
      existingEntries.set(`${entry.date}\u0000${entry.routineId}`, entry);
    }
  });

  const completedEntries = Object.entries(activityLog || {}).flatMap(([date, routineIds]) => {
    const ids = Array.isArray(routineIds) ? routineIds : routineIds ? [routineIds] : [];
    return ids.map(routineId => {
      const existing = existingEntries.get(`${date}\u0000${routineId}`);
      const routine = routines.find(item => item.id === routineId);
      const seedTime = seedTimes.get(`${date}\u0000${routineId}`) || {};
      return {
        ...existing,
        date,
        routineId,
        routineName: existing?.routineName || routine?.name || 'Rutina eliminada',
        loggedAt: existing?.loggedAt || seedTime.loggedAt || null,
        startedAt: existing?.startedAt || seedTime.startedAt || null,
        finishedAt: existing?.finishedAt || seedTime.finishedAt || null
      };
    });
  });
  const completedKeys = new Set(completedEntries.map(entry => `${entry.date}\u0000${entry.routineId}`));
  const inProgressEntries = [...existingEntries.values()].filter(entry =>
    entry.startedAt && !completedKeys.has(`${entry.date}\u0000${entry.routineId}`)
  );
  return [...completedEntries, ...inProgressEntries];
}

function getActivitySeedTimes(activity) {
  const seedTimes = new Map();
  (activity.completedDates || []).forEach(entry => {
    if (typeof entry !== 'object' || !entry.routineId) return;
    seedTimes.set(`${entry.date}\u0000${entry.routineId}`, {
      loggedAt: entry.completedAt || null,
      startedAt: entry.startedAt || null,
      finishedAt: entry.finishedAt || (entry.startedAt ? entry.completedAt : null)
    });
  });
  return seedTimes;
}

// Carga un JSON desde /data
async function fetchJSON(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`No se pudo cargar ${path} (${res.status})`);
  return res.json();
}

// Construye el estado inicial a partir de los archivos JSON de /data
async function createInitialState(activityData) {
  const [water, routines, activity, health, reminders] = await Promise.all([
    fetchJSON('data/water.json'),
    fetchJSON('data/routines.json'),
    activityData ? Promise.resolve(activityData) : fetchJSON('data/activity.json'),
    fetchJSON('data/health-records.json'),
    fetchJSON('data/reminders.json')
  ]);

  const today = new Date();
  const todayKey = getLocalDateKey(today);

  const completedDates = [];
  const activityLog = {};
  const activityHistory = [];

  function logRoutine(date, routineId, completedAt, startedAt, finishedAt) {
    if (!routineId) return;
    activityLog[date] = [...new Set([...(activityLog[date] || []), routineId])];
    const existing = activityHistory.find(entry => entry.date === date && entry.routineId === routineId);
    if (existing) {
      if (completedAt) existing.loggedAt = completedAt;
      if (startedAt) existing.startedAt = startedAt;
      if (finishedAt || (startedAt && completedAt)) existing.finishedAt = finishedAt || completedAt;
      return;
    }
    activityHistory.push({
      date,
      routineId,
      loggedAt: completedAt || null,
      startedAt: startedAt || null,
      finishedAt: finishedAt || (startedAt ? completedAt : null)
    });
  }

  // a) Relativos: "hace N días" (opcional)
  (activity.completedDaysAgo || []).forEach(entry => {
    const daysAgo = typeof entry === 'object' ? entry.daysAgo : entry;
    const routineId = typeof entry === 'object' ? entry.routineId : null;
    const completedAt = typeof entry === 'object' ? entry.completedAt : null;
    const startedAt = typeof entry === 'object' ? entry.startedAt : null;
    const finishedAt = typeof entry === 'object' ? entry.finishedAt : null;
    const prev = new Date(today);
    prev.setDate(today.getDate() - daysAgo);
    if (!activity.onlyCurrentMonth || prev.getMonth() === today.getMonth()) {
      const key = getLocalDateKey(prev);
      completedDates.push(key);
      logRoutine(key, routineId, completedAt, startedAt, finishedAt);
    }
  });

  // b) Fechas fijas: "AAAA-MM-DD" o { date, routineId, completedAt, startedAt, finishedAt }
  const currentMonthPrefix = todayKey.slice(0, 7);
  (activity.completedDates || []).forEach(entry => {
    const date = typeof entry === 'object' ? entry.date : entry;
    const routineId = typeof entry === 'object' ? entry.routineId : null;
    const completedAt = typeof entry === 'object' ? entry.completedAt : null;
    const startedAt = typeof entry === 'object' ? entry.startedAt : null;
    const finishedAt = typeof entry === 'object' ? entry.finishedAt : null;
    if (activity.onlyCurrentMonth && !date.startsWith(currentMonthPrefix)) return;
    if (!completedDates.includes(date)) completedDates.push(date);
    logRoutine(date, routineId, completedAt, startedAt, finishedAt);
  });

  const healthRecords = health.records.map(({ monthsAgo, ...rec }) => {
    const d = new Date(today);
    d.setMonth(today.getMonth() - (monthsAgo || 0));
    return recalculateHealthRecord({ ...rec, date: getLocalDateKey(d) });
  });

  const savedRoutines = routines.routines.map(routine => ({
    ...routine,
    days: Array.isArray(routine.days) ? routine.days : []
  }));

  return {
    waterLogs: { [todayKey]: water.todayInitialMl },
    waterHistory: [],
    routines: savedRoutines,
    selectedRoutineId: routines.selectedRoutineId,
    completedActivityDates: completedDates,
    activityLog,
    activityHistory: buildActivityHistory(activityLog, savedRoutines, activityHistory),
    healthRecords,
    menstrualCycles: [],
    medications: [],
    medicationLogs: {},
    reminders
  };
}

async function loadState(activityData) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = await createInitialState(activityData);
      saveState(initial);
      return initial;
    }
    const parsed = JSON.parse(raw);
    parsed.waterHistory = Array.isArray(parsed.waterHistory) ? parsed.waterHistory : [];
    parsed.healthRecords = (parsed.healthRecords || []).map(recalculateHealthRecord);
    parsed.menstrualCycles = Array.isArray(parsed.menstrualCycles)
      ? parsed.menstrualCycles.map(cycle => ({
          ...cycle,
          active: cycle.active === true
        }))
      : [];
    parsed.medications = Array.isArray(parsed.medications) ? parsed.medications : [];
    parsed.medicationLogs = parsed.medicationLogs && typeof parsed.medicationLogs === 'object'
      ? parsed.medicationLogs
      : {};
    parsed.activityLog = Object.fromEntries(
      Object.entries(parsed.activityLog || {}).map(([date, routineIds]) => [
        date,
        Array.isArray(routineIds) ? [...new Set(routineIds.filter(Boolean))] : routineIds ? [routineIds] : []
      ])
    );
    parsed.routines = parsed.routines.map(routine => ({
      ...routine,
      days: Array.isArray(routine.days) ? routine.days : []
    }));
    parsed.activityHistory = buildActivityHistory(
      parsed.activityLog,
      parsed.routines,
      parsed.activityHistory,
      getActivitySeedTimes(activityData)
    );
    return parsed;
  } catch (err) {
    console.error('Error cargando estado:', err);
    throw err;
  }
}

function saveState(newState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(newState));
  } catch (err) {
    console.error('Error guardando en localStorage:', err);
  }
}

let appState = null;

// -----------------------------------------------------------
// 3. TOAST DE NOTIFICACIÓN VISUAL (SIN ALERT)
// -----------------------------------------------------------
let toastTimeout = null;
function showToast(message, type = 'success') {
  const banner = document.getElementById('toastBanner');
  const text = document.getElementById('toastText');
  const icon = document.getElementById('toastIcon');

  text.textContent = message;
  icon.textContent = type === 'warn' ? '!' : '✓';
  icon.className = type === 'warn' ? 'text-amber-400 font-bold' : 'text-brand-400 font-bold';

  banner.classList.remove('opacity-0', '-translate-y-2', 'pointer-events-none');
  banner.classList.add('opacity-100', 'translate-y-0');

  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    banner.classList.remove('opacity-100', 'translate-y-0');
    banner.classList.add('opacity-0', '-translate-y-2', 'pointer-events-none');
  }, 2600);
}

// -----------------------------------------------------------
// 4. LÓGICA DE HIDRATACIÓN (TOPE 2500 ML)
// -----------------------------------------------------------
function getTodayWater() {
  const key = getLocalDateKey();
  return appState.waterLogs[key] || 0;
}

function recordWaterChange(dateKey, amountMl) {
  appState.waterHistory = Array.isArray(appState.waterHistory) ? appState.waterHistory : [];
  appState.waterHistory.push({
    date: dateKey,
    amountMl,
    loggedAt: new Date().toISOString()
  });
}

function addWater(deltaMl) {
  const key = getLocalDateKey();
  const current = getTodayWater();

  if (deltaMl > 0 && current >= WATER_CAP_ML) {
    showToast('¡Ya alcanzaste el tope diario de 2500 ml!', 'warn');
    return;
  }

  const updated = Math.max(0, Math.min(WATER_CAP_ML, current + deltaMl));
  const recordedChange = updated - current;
  if (recordedChange) recordWaterChange(key, recordedChange);
  appState.waterLogs[key] = updated;
  saveState(appState);
  renderAll();

  if (updated === WATER_CAP_ML && current < WATER_CAP_ML) {
    showToast('¡Meta diaria de 2500 ml completada! 💧');
  } else if (recordedChange > 0) {
    showToast(`+${recordedChange} ml registrados (${updated} / 2500 ml)`);
  } else if (recordedChange < 0) {
    showToast(`Ajuste de ${recordedChange} ml registrado (${updated} / 2500 ml)`);
  } else {
    showToast(`Ajustado a ${updated} ml`);
  }
}

function resetTodayWater() {
  const key = getLocalDateKey();
  appState.waterHistory = (appState.waterHistory || []).filter(entry => entry.date !== key);
  appState.waterLogs[key] = 0;
  saveState(appState);
  renderAll();
  showToast('Registro de agua de hoy reiniciado a 0 ml');
}

// -----------------------------------------------------------
// 5. LÓGICA DE SALUD MENSUAL (IMC, ICC, ICA Y RIESGO)
// -----------------------------------------------------------
function calculateBodyMetrics(sex, heightCm, weightKg, waistCm, hipCm) {
  const heightM = heightCm / 100;
  const imc = weightKg / (heightM * heightM);
  const icc = waistCm / hipCm;
  const ica = waistCm / heightCm;

  // Clasificación orientativa de IMC
  let imcCategory = 'Normal';
  if (imc < 18.5) imcCategory = 'Bajo peso';
  else if (imc >= 25 && imc < 30) imcCategory = 'Sobrepeso';
  else if (imc >= 30) imcCategory = 'Obesidad';

  const highIcc = sex === 'M' ? icc >= 1.0 : icc > 0.85;
  const highIca = ica >= 0.50;
  const veryHighIca = ica >= 0.60;
  const highImc = imc >= 30;
  const increasedRisk = imc >= 25 || highIca;

  let riskLevel = 'Bajo';
  let riskBadgeClass = 'bg-emerald-100 text-emerald-800';

  if (highImc || highIcc || veryHighIca) {
    riskLevel = 'Alto';
    riskBadgeClass = 'bg-rose-100 text-rose-800';
  } else if (increasedRisk) {
    riskLevel = 'Aumentado';
    riskBadgeClass = 'bg-amber-100 text-amber-800';
  }

  return {
    imc: Number(imc.toFixed(1)),
    icc: Number(icc.toFixed(2)),
    ica: Number(ica.toFixed(2)),
    imcCategory,
    iccStatus: highIcc ? 'Alto' : 'Óptimo',
    icaStatus: veryHighIca ? 'Alto' : highIca ? 'Riesgo aumentado' : 'Óptimo',
    riskLevel,
    riskBadgeClass
  };
}

function recalculateHealthRecord(record) {
  const measurements = [record.height, record.weight, record.waist, record.hip];
  if (!['M', 'F'].includes(record.sex) ||
    !measurements.every(value => Number.isFinite(value) && value > 0)) {
    return record;
  }

  return {
    ...record,
    ...calculateBodyMetrics(record.sex, record.height, record.weight, record.waist, record.hip)
  };
}

const healthMetricsModal = document.getElementById('healthMetricsModal');
document.getElementById('openHealthMetricsModalBtn').addEventListener('click', () => {
  healthMetricsModal.showModal();
});
document.getElementById('closeHealthMetricsModalBtn').addEventListener('click', () => {
  healthMetricsModal.close();
});

document.getElementById('healthMetricsForm').addEventListener('submit', function (e) {
  e.preventDefault();
  const sex = document.querySelector('input[name="bioSex"]:checked').value;
  const height = parseFloat(document.getElementById('inputHeight').value);
  const weight = parseFloat(document.getElementById('inputWeight').value);
  const waist = parseFloat(document.getElementById('inputWaist').value);
  const hip = parseFloat(document.getElementById('inputHip').value);

  if (!height || !weight || !waist || !hip) return;

  const metrics = calculateBodyMetrics(sex, height, weight, waist, hip);
  const record = {
    id: 'hr-' + Date.now(),
    date: getLocalDateKey(),
    sex,
    height,
    weight,
    waist,
    hip,
    ...metrics
  };

  appState.healthRecords.unshift(record);
  saveState(appState);
  renderAll();
  healthMetricsModal.close();
  showToast('Chequeo mensual calculado y guardado');
});

function deleteHealthRecord(id) {
  appState.healthRecords = appState.healthRecords.filter(r => r.id !== id);
  saveState(appState);
  renderAll();
  showToast('Registro eliminado');
}

// -----------------------------------------------------------
// 5B. CICLO MENSTRUAL Y MEDICAMENTOS
// -----------------------------------------------------------
function addDateDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function getDateDifferenceInDays(startDate, endDate) {
  const startUtc = Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const endUtc = Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  return Math.round((endUtc - startUtc) / 86400000);
}

function formatLongDate(dateKey) {
  return parseDateKey(dateKey).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function getSortedMenstrualCycles() {
  return [...appState.menstrualCycles].sort((a, b) => a.startDate.localeCompare(b.startDate));
}

function getCycleEndKey(cycle) {
  return cycle.active ? getLocalDateKey() : cycle.endDate;
}

function isDateInMenstrualCycle(cycle, dateKey) {
  return dateKey >= cycle.startDate && dateKey <= getCycleEndKey(cycle);
}

function getCycleForecast() {
  const cycles = getSortedMenstrualCycles();
  if (!cycles.length) return null;

  const intervals = cycles.slice(1).map((cycle, index) =>
    getDateDifferenceInDays(parseDateKey(cycles[index].startDate), parseDateKey(cycle.startDate))
  ).filter(days => days > 0);
  const recentIntervals = intervals.slice(-6);
  const averageLength = recentIntervals.length
    ? Math.round(recentIntervals.reduce((sum, days) => sum + days, 0) / recentIntervals.length)
    : 28;
  const latestCycle = cycles[cycles.length - 1];
  const nextPeriod = addDateDays(parseDateKey(latestCycle.startDate), averageLength);
  const periodDuration = getDateDifferenceInDays(
    parseDateKey(latestCycle.startDate),
    parseDateKey(getCycleEndKey(latestCycle))
  ) + 1;

  return {
    cycles,
    averageLength,
    nextPeriodKey: getLocalDateKey(nextPeriod),
    ovulationKey: getLocalDateKey(addDateDays(nextPeriod, -14)),
    periodDuration,
    intervals
  };
}

function getMedicationEndDateExclusive(medication) {
  if (medication.durationType === 'ongoing') return null;
  const startDate = parseDateKey(medication.startDate);
  let endDate;
  if (medication.durationType === 'days') {
    endDate = addDateDays(startDate, medication.durationValue);
  } else {
    const targetMonth = startDate.getMonth() + medication.durationValue;
    const targetYear = startDate.getFullYear() + Math.floor(targetMonth / 12);
    const normalizedMonth = targetMonth % 12;
    const lastDayOfTargetMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
    endDate = new Date(targetYear, normalizedMonth, Math.min(startDate.getDate(), lastDayOfTargetMonth));
  }

  const [hours, minutes] = medication.startTime.split(':').map(Number);
  endDate.setHours(hours, minutes, 0, 0);
  return endDate;
}

function getMedicationOccurrencesOnDate(medication, dateKey) {
  const dayStart = parseDateKey(dateKey);
  const dayEnd = addDateDays(dayStart, 1);
  const startDate = parseDateKey(medication.startDate);
  const [hours, minutes] = medication.startTime.split(':').map(Number);
  const firstDose = new Date(startDate);
  firstDose.setHours(hours, minutes, 0, 0);
  const endDate = getMedicationEndDateExclusive(medication);
  const endTime = endDate ? endDate.getTime() : Number.POSITIVE_INFINITY;
  const doses = [];

  if (medication.intervalType === 'hours') {
    const intervalMs = medication.intervalValue * 60 * 60 * 1000;
    const firstOccurrenceIndex = Math.max(0, Math.ceil((dayStart.getTime() - firstDose.getTime()) / intervalMs));
    let occurrence = new Date(firstDose.getTime() + firstOccurrenceIndex * intervalMs);
    while (occurrence < dayEnd && occurrence.getTime() < endTime) {
      doses.push(occurrence);
      occurrence = new Date(occurrence.getTime() + intervalMs);
    }
    return doses;
  }

  const dayDifference = getDateDifferenceInDays(startDate, dayStart);
  if (
    dayDifference >= 0 &&
    dayDifference % medication.intervalValue === 0 &&
    dayStart.getTime() < endTime
  ) {
    const occurrence = new Date(dayStart);
    occurrence.setHours(hours, minutes, 0, 0);
    if (occurrence >= firstDose && occurrence.getTime() < endTime) doses.push(occurrence);
  }
  return doses;
}

function getMedicationOccurrenceKey(medication, occurrence) {
  return `${medication.id}:${occurrence.toISOString()}`;
}

function getCurrentCycleStatus(forecast = getCycleForecast()) {
  if (!forecast) return { phaseText: '🌱 Fase sin registrar - Día —' };
  const today = getLocalDateKey();
  const currentCycle = [...forecast.cycles].reverse().find(cycle => cycle.startDate <= today);
  if (!currentCycle) return { phaseText: '🌱 Fase sin iniciar - Día —' };

  const cycleDay = getDateDifferenceInDays(parseDateKey(currentCycle.startDate), parseDateKey(today)) + 1;
  const currentBleedingDays = getDateDifferenceInDays(
    parseDateKey(currentCycle.startDate),
    parseDateKey(getCycleEndKey(currentCycle))
  ) + 1;
  const estimatedOvulationDay = forecast.averageLength - 13;
  let phase;
  if (cycleDay <= currentBleedingDays) phase = '🩸 Fase Menstrual';
  else if (cycleDay > forecast.averageLength) phase = '🩸 Fase Menstrual esperada';
  else if (Math.abs(cycleDay - estimatedOvulationDay) <= 1) phase = '🌸 Fase Ovulatoria';
  else if (cycleDay < estimatedOvulationDay) phase = '🌱 Fase Folicular';
  else phase = '🌙 Fase Lútea';

  return {
    currentCycle,
    cycleDay,
    phaseText: `${phase} - Día ${cycleDay}`
  };
}

function renderCurrentCycleSummary() {
  const container = document.getElementById('currentCycleSummary');
  const forecast = getCycleForecast();
  if (!forecast) {
    container.innerHTML = '<p class="text-sm font-semibold text-slate-700">Aún no hay ciclos registrados.</p><p class="mt-1 text-xs text-slate-500">Agrega periodos anteriores para obtener estimaciones.</p>';
    return;
  }

  const cycleStatus = getCurrentCycleStatus(forecast);
  if (!cycleStatus.currentCycle) {
    container.innerHTML = `<p class="text-sm font-semibold text-slate-700">${cycleStatus.phaseText}</p>`;
    return;
  }

  const predictionNote = forecast.intervals.length
    ? `${forecast.averageLength} días de promedio`
    : 'estimación inicial de 28 días';
  container.innerHTML = `
    <p class="text-sm font-extrabold text-rose-900">${cycleStatus.phaseText}</p>
    <p class="mt-2 text-xs text-slate-600">Inicio del ciclo: <strong>${formatHealthRecordDate(cycleStatus.currentCycle.startDate)}</strong></p>
    <div class="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
      <div class="rounded-xl bg-white/80 p-3">
        <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Próximo periodo estimado</p>
        <p class="mt-1 text-xs font-bold text-slate-800">${formatHealthRecordDate(forecast.nextPeriodKey)}</p>
      </div>
      <div class="rounded-xl bg-white/80 p-3">
        <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Ovulación estimada</p>
        <p class="mt-1 text-xs font-bold text-slate-800">${formatHealthRecordDate(forecast.ovulationKey)}</p>
      </div>
    </div>
    <p class="mt-2 text-[10px] text-slate-500">Predicción basada en ${predictionNote}; puede variar y no es un método anticonceptivo.</p>`;
}

function renderSummaryHealthTracker() {
  const phaseEl = document.getElementById('summaryCyclePhase');
  const medicationsEl = document.getElementById('summaryMedicationList');
  const countsEl = document.getElementById('summaryMedicationCounts');
  const currentCycle = getCurrentCycleStatus();
  phaseEl.textContent = currentCycle.phaseText;

  const todayKey = getLocalDateKey();
  const todaysDoses = appState.medications.flatMap(medication =>
    getMedicationOccurrencesOnDate(medication, todayKey).map(occurrence => {
      const occurrenceKey = getMedicationOccurrenceKey(medication, occurrence);
      return {
        medication,
        occurrence,
        taken: Boolean(appState.medicationLogs[occurrenceKey])
      };
    })
  ).sort((a, b) => a.occurrence - b.occurrence);
  const takenCount = todaysDoses.filter(dose => dose.taken).length;
  countsEl.textContent = todaysDoses.length
    ? `${takenCount}/${todaysDoses.length} tomadas`
    : '0/0 tomadas';

  if (!todaysDoses.length) {
    medicationsEl.innerHTML = '<p class="text-[10px] text-slate-400">No hay tomas programadas para hoy.</p>';
    return;
  }

  const pendingDoses = todaysDoses.filter(dose => !dose.taken);
  if (!pendingDoses.length) {
    medicationsEl.innerHTML = '<p class="text-[10px] font-semibold text-emerald-700">Todas las tomas del día están realizadas.</p>';
    return;
  }

  medicationsEl.innerHTML = pendingDoses.map(({ medication, occurrence }) => `
    <div class="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-2.5 py-2">
      <p class="min-w-0 truncate text-[11px] font-medium text-slate-700">
        ${occurrence.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })} · ${escapeHtml(medication.name)}
      </p>
      <span class="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-800">
        Pendiente
      </span>
    </div>
  `).join('');
}

function renderCycleHistory() {
  const container = document.getElementById('cycleHistoryList');
  const cycles = getSortedMenstrualCycles().reverse();
  if (!cycles.length) {
    container.innerHTML = '<p class="text-xs text-slate-400 text-center py-2">Sin periodos previos.</p>';
    return;
  }

  const renderCycles = items => items.map(cycle => {
    const bleedingDays = getDateDifferenceInDays(
      parseDateKey(cycle.startDate),
      parseDateKey(getCycleEndKey(cycle))
    ) + 1;
    const nextCycle = getSortedMenstrualCycles().find(item => item.startDate > cycle.startDate);
    const cycleLength = nextCycle
      ? getDateDifferenceInDays(parseDateKey(cycle.startDate), parseDateKey(nextCycle.startDate))
      : null;
    const regularity = cycleLength === null
      ? 'Pendiente'
      : cycleLength >= 21 && cycleLength <= 35 ? 'Regular' : 'Irregular';
    const badgeClass = regularity === 'Regular'
      ? 'bg-emerald-100 text-emerald-800'
      : regularity === 'Irregular' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600';
    const cycleLengthText = cycleLength === null
      ? 'A la espera del siguiente inicio para calcular regularidad'
      : `Ciclo ${cycleLength} días · ${regularity.toLowerCase()}`;

    return `
      <div class="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/70 bg-slate-50 p-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-xs font-bold text-slate-800">${formatHealthRecordDate(cycle.startDate)} – ${cycle.active ? 'Activo' : formatHealthRecordDate(cycle.endDate)}</span>
            ${cycle.active ? '<span class="rounded-full px-2 py-0.5 text-[10px] font-bold bg-rose-100 text-rose-800">Activo</span>' : ''}
            ${cycleLength !== null ? `<span class="rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeClass}">${regularity}</span>` : ''}
          </div>
          <p class="mt-1 text-[11px] text-slate-500">${bleedingDays} ${bleedingDays === 1 ? 'día' : 'días'} de periodo · ${cycleLengthText}</p>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          ${cycle.active ? `<button type="button" data-finalize-cycle="${escapeHtml(cycle.id)}" class="rounded-xl px-2.5 py-2 text-[10px] font-bold text-rose-700 transition hover:bg-rose-100">Finalizar periodo</button>` : ''}
          <button type="button" data-delete-cycle="${escapeHtml(cycle.id)}" aria-label="Eliminar periodo"
            class="rounded-xl p-2 text-xs font-bold text-slate-400 transition hover:bg-rose-50 hover:text-rose-600">✕</button>
        </div>
      </div>`;
  }).join('');
  const recentCycles = cycles.slice(0, 3);
  const olderCycles = cycles.slice(3);
  container.innerHTML = `
    <div class="space-y-2">${renderCycles(recentCycles)}</div>
    ${olderCycles.length ? `
      <details class="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
        <summary class="cursor-pointer text-xs font-semibold text-rose-700">Ver más (${olderCycles.length} ${olderCycles.length === 1 ? 'periodo' : 'periodos'})</summary>
        <div class="mt-2 space-y-2">${renderCycles(olderCycles)}</div>
      </details>
    ` : ''}
  `;
}

function getHealthCalendarMarkers(dateKey, forecast) {
  const period = appState.menstrualCycles.some(cycle => isDateInMenstrualCycle(cycle, dateKey));
  const predictedPeriod = Boolean(forecast &&
    dateKey >= forecast.nextPeriodKey &&
    dateKey < getLocalDateKey(addDateDays(parseDateKey(forecast.nextPeriodKey), forecast.periodDuration)));
  const ovulation = Boolean(forecast && dateKey === forecast.ovulationKey);
  const medications = appState.medications.some(medication =>
    getMedicationOccurrencesOnDate(medication, dateKey).length > 0
  );
  return { period, predictedPeriod, ovulation, medications };
}

function renderHealthCalendarGrid() {
  const grid = document.getElementById('healthCalendarGrid');
  const title = document.getElementById('healthCalendarMonthTitle');
  const monthDate = new Date(healthCalendarMonth.getFullYear(), healthCalendarMonth.getMonth(), 1);
  title.textContent = monthDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

  const firstWeekday = (monthDate.getDay() + 6) % 7;
  const daysInMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate();
  const today = getLocalDateKey();
  const forecast = getCycleForecast();
  let html = Array.from({ length: firstWeekday }, () => '<div class="min-h-[48px]"></div>').join('');

  for (let day = 1; day <= daysInMonth; day++) {
    const dateKey = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const markers = getHealthCalendarMarkers(dateKey, forecast);
    const isSelected = dateKey === selectedHealthDate;
    const isToday = dateKey === today;
    const classes = ['relative flex min-h-[48px] flex-col items-center justify-center rounded-xl border text-xs font-semibold transition'];
    if (markers.period) classes.push('border-rose-200 bg-rose-100 text-rose-800');
    else if (markers.predictedPeriod) classes.push('border-rose-100 bg-rose-50 text-rose-700');
    else if (markers.ovulation) classes.push('border-violet-200 bg-violet-50 text-violet-700');
    else classes.push('border-slate-100 bg-slate-50 text-slate-600');
    if (isToday) classes.push('ring-1 ring-brand-500');
    if (isSelected) classes.push('ring-2 ring-brand-400 ring-offset-1');
    const markerDots = [
      markers.medications ? '<span class="h-1 w-1 rounded-full bg-brand-600"></span>' : '',
      markers.ovulation ? '<span class="h-1 w-1 rounded-full bg-violet-500"></span>' : ''
    ].join('');
    const label = `${formatLongDate(dateKey)}${markers.period ? ', periodo' : ''}${markers.ovulation ? ', ovulación estimada' : ''}${markers.medications ? ', medicamento programado' : ''}`;
    html += `<button type="button" data-health-calendar-date="${dateKey}" aria-pressed="${isSelected}" aria-label="${label}" class="${classes.join(' ')}"><span>${day}</span><span class="mt-0.5 flex h-1 gap-0.5">${markerDots}</span></button>`;
  }

  grid.innerHTML = html;
}

function renderHealthSelectedDate() {
  const title = document.getElementById('healthSelectedDateTitle');
  const container = document.getElementById('healthSelectedDateEntries');
  const forecast = getCycleForecast();
  const dateKey = selectedHealthDate;
  title.textContent = parseDateKey(dateKey).toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
  const entries = [];
  const actualCycle = appState.menstrualCycles.find(cycle => isDateInMenstrualCycle(cycle, dateKey));
  if (actualCycle) {
    entries.push(`
      <div class="rounded-xl border border-rose-100 bg-rose-50 p-3">
        <p class="text-xs font-semibold text-rose-800">🩸 ${actualCycle.active ? 'Periodo activo' : 'Periodo registrado'}</p>
        ${actualCycle.active ? `
          <button type="button" data-finalize-cycle="${escapeHtml(actualCycle.id)}"
            class="mt-2 w-full rounded-xl bg-rose-600 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-rose-700">
            Finalizar periodo
          </button>` : ''}
      </div>`);
  } else if (forecast && dateKey >= forecast.nextPeriodKey &&
    dateKey < getLocalDateKey(addDateDays(parseDateKey(forecast.nextPeriodKey), forecast.periodDuration))) {
    entries.push('<div class="rounded-xl border border-rose-100 bg-rose-50 p-3 text-xs font-semibold text-rose-800">🩸 Periodo estimado</div>');
  }
  if (forecast && dateKey === forecast.ovulationKey) {
    entries.push('<div class="rounded-xl border border-violet-100 bg-violet-50 p-3 text-xs font-semibold text-violet-800">🌸 Ovulación estimada</div>');
  }
  if (!actualCycle && dateKey <= getLocalDateKey()) {
    entries.push(`
      <div class="rounded-xl border border-rose-100 bg-rose-50/60 p-3">
        <button type="button" data-mark-menstrual-day="${dateKey}"
          class="w-full rounded-xl bg-rose-600 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-rose-700">
          🩸 Marcar como día de menstruación
        </button>
        <p class="mt-1.5 text-[10px] text-slate-500">Si es contiguo a un periodo registrado, lo prolonga; de lo contrario, registra un nuevo día.</p>
      </div>`);
  }

  appState.medications.forEach(medication => {
    getMedicationOccurrencesOnDate(medication, dateKey).forEach(occurrence => {
      const occurrenceKey = getMedicationOccurrenceKey(medication, occurrence);
      const isTaken = Boolean(appState.medicationLogs[occurrenceKey]);
      const isFuture = occurrence > new Date();
      const buttonText = isTaken ? 'Tomado ✓' : 'Marcar tomado';
      const buttonClass = isTaken
        ? 'bg-emerald-100 text-emerald-800'
        : 'bg-brand-600 text-white hover:bg-brand-700';
      entries.push(`
        <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
          <div class="min-w-0">
            <p class="text-xs font-bold text-slate-800">💊 ${escapeHtml(medication.name)} · ${occurrence.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</p>
            <p class="mt-0.5 text-[11px] text-slate-500">${escapeHtml(medication.dose)}</p>
          </div>
          <button type="button" data-medication-occurrence="${escapeHtml(occurrenceKey)}"
            class="rounded-xl px-3 py-2 text-[11px] font-bold transition ${buttonClass}" ${isFuture ? 'disabled title="No se puede marcar una toma futura"' : ''}>
            ${buttonText}
          </button>
        </div>`);
    });
  });

  container.innerHTML = entries.length
    ? entries.join('')
    : '<p class="rounded-xl bg-slate-50 p-3 text-xs text-slate-400">Sin ciclos ni tomas programadas para este día.</p>';
}

function markMenstrualDay(dateKey) {
  if (dateKey > getLocalDateKey()) {
    showToast('No puedes marcar un día futuro como menstruación.', 'warn');
    return;
  }
  if (appState.menstrualCycles.some(cycle => isDateInMenstrualCycle(cycle, dateKey))) {
    showToast('Ese día ya está marcado como menstruación.', 'warn');
    return;
  }

  const cycles = getSortedMenstrualCycles();
  const previousCycle = cycles.find(cycle =>
    getLocalDateKey(addDateDays(parseDateKey(getCycleEndKey(cycle)), 1)) === dateKey
  );
  const nextCycle = cycles.find(cycle =>
    getLocalDateKey(addDateDays(parseDateKey(cycle.startDate), -1)) === dateKey
  );

  if (previousCycle && nextCycle) {
    previousCycle.endDate = nextCycle.endDate;
    previousCycle.active = previousCycle.active || nextCycle.active;
    appState.menstrualCycles = cycles.filter(cycle => cycle.id !== nextCycle.id);
  } else if (previousCycle) {
    previousCycle.endDate = dateKey;
  } else if (nextCycle) {
    nextCycle.startDate = dateKey;
  } else {
    appState.menstrualCycles.push({
      id: `cycle-${Date.now()}`,
      startDate: dateKey,
      endDate: dateKey,
      active: true
    });
  }

  saveState(appState);
  renderAll();
  showToast('Día de menstruación registrado');
}

function finalizeMenstrualCycle(cycleId) {
  const cycle = appState.menstrualCycles.find(item => item.id === cycleId);
  if (!cycle || !cycle.active) return;

  cycle.endDate = getCycleEndKey(cycle);
  cycle.active = false;
  saveState(appState);
  renderAll();
  showToast('Periodo finalizado');
}

function renderHealthTracker() {
  if (!appState) return;
  renderCurrentCycleSummary();
  renderCycleHistory();
  renderMedicationList();
  renderHealthCalendarGrid();
  renderHealthSelectedDate();
}

function renderMedicationList() {
  const container = document.getElementById('medicationList');
  if (!appState.medications.length) {
    container.innerHTML = '<p class="text-xs text-slate-400 text-center py-2">Aún no hay medicamentos registrados.</p>';
    return;
  }

  const today = getLocalDateKey();
  const now = new Date();
  container.innerHTML = [...appState.medications].sort((a, b) => a.startDate.localeCompare(b.startDate)).map(medication => {
    const endDate = getMedicationEndDateExclusive(medication);
    const status = medication.startDate > today
      ? 'Programado'
      : !endDate || now < endDate ? 'Activo' : 'Finalizado';
    const duration = medication.durationType === 'ongoing'
      ? 'Sin finalización'
      : `${medication.durationValue} ${medication.durationType === 'days' ? 'días' : 'meses'}`;
    const interval = medication.intervalType === 'hours'
      ? `Cada ${medication.intervalValue} h`
      : `Cada ${medication.intervalValue} días`;
    const statusClass = status === 'Activo'
      ? 'bg-emerald-100 text-emerald-800'
      : status === 'Programado' ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-600';
    return `
      <div class="flex items-start justify-between gap-2 rounded-2xl border border-slate-200/70 bg-slate-50 p-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-xs font-bold text-slate-800">${escapeHtml(medication.name)}</span>
            <span class="rounded-full px-2 py-0.5 text-[10px] font-bold ${statusClass}">${status}</span>
          </div>
          <p class="mt-1 text-[11px] text-slate-600">${escapeHtml(medication.dose)} · ${interval} · ${duration}</p>
          <p class="text-[10px] text-slate-500">Desde ${formatHealthRecordDate(medication.startDate)} a las ${escapeHtml(medication.startTime)}</p>
        </div>
        <button type="button" data-delete-medication="${escapeHtml(medication.id)}" aria-label="Eliminar medicamento"
          class="shrink-0 rounded-xl p-2 text-xs font-bold text-slate-400 transition hover:bg-rose-50 hover:text-rose-600">✕</button>
      </div>`;
  }).join('');
}

const cycleModal = document.getElementById('cycleModal');
const cycleForm = document.getElementById('cycleForm');
document.getElementById('openCycleModalBtn').addEventListener('click', () => {
  cycleForm.reset();
  document.getElementById('cycleStartDate').max = getLocalDateKey();
  document.getElementById('cycleEndDate').max = getLocalDateKey();
  document.getElementById('cycleStartDate').value = selectedHealthDate <= getLocalDateKey()
    ? selectedHealthDate
    : getLocalDateKey();
  document.getElementById('cycleEndDate').value = document.getElementById('cycleStartDate').value;
  document.getElementById('cycleFormError').classList.add('hidden');
  cycleModal.showModal();
});
document.getElementById('closeCycleModalBtn').addEventListener('click', () => cycleModal.close());
cycleForm.addEventListener('submit', event => {
  event.preventDefault();
  const startDate = document.getElementById('cycleStartDate').value;
  const endDate = document.getElementById('cycleEndDate').value;
  const error = document.getElementById('cycleFormError');
  const overlap = appState.menstrualCycles.some(cycle =>
    startDate <= getCycleEndKey(cycle) && endDate >= cycle.startDate
  );
  if (startDate > endDate || endDate > getLocalDateKey() || overlap) {
    error.textContent = overlap
      ? 'Este periodo se superpone con otro registro.'
      : 'Revisa las fechas: el inicio debe ser anterior al fin y no puede estar en el futuro.';
    error.classList.remove('hidden');
    return;
  }

  appState.menstrualCycles.push({
    id: `cycle-${Date.now()}`,
    startDate,
    endDate
  });
  selectedHealthDate = startDate;
  healthCalendarMonth = new Date(parseDateKey(startDate).getFullYear(), parseDateKey(startDate).getMonth(), 1);
  saveState(appState);
  renderAll();
  cycleModal.close();
  showToast('Periodo registrado');
});

document.getElementById('cycleHistoryList').addEventListener('click', event => {
  const finalizeButton = event.target.closest('[data-finalize-cycle]');
  if (finalizeButton) {
    finalizeMenstrualCycle(finalizeButton.dataset.finalizeCycle);
    return;
  }

  const button = event.target.closest('[data-delete-cycle]');
  if (!button) return;
  appState.menstrualCycles = appState.menstrualCycles.filter(cycle => cycle.id !== button.dataset.deleteCycle);
  saveState(appState);
  renderAll();
  showToast('Periodo eliminado');
});

const medicationModal = document.getElementById('medicationModal');
const medicationForm = document.getElementById('medicationForm');
const medicationDurationType = document.getElementById('medicationDurationType');
const medicationDurationValue = document.getElementById('medicationDurationValue');
const medicationIntervalType = document.getElementById('medicationIntervalType');
const medicationIntervalValue = document.getElementById('medicationIntervalValue');

function updateMedicationFormConstraints() {
  const isOngoing = medicationDurationType.value === 'ongoing';
  document.getElementById('medicationDurationValueWrap').classList.toggle('hidden', isOngoing);
  medicationDurationValue.required = !isOngoing;
  medicationDurationValue.max = medicationDurationType.value === 'months' ? '120' : '3650';
  medicationIntervalValue.max = medicationIntervalType.value === 'hours' ? '24' : '3650';
}

medicationDurationType.addEventListener('change', updateMedicationFormConstraints);
medicationIntervalType.addEventListener('change', updateMedicationFormConstraints);
document.getElementById('openMedicationModalBtn').addEventListener('click', () => {
  medicationForm.reset();
  document.getElementById('medicationStartDate').value = selectedHealthDate;
  document.getElementById('medicationStartTime').value = new Date().toTimeString().slice(0, 5);
  updateMedicationFormConstraints();
  medicationModal.showModal();
});
document.getElementById('closeMedicationModalBtn').addEventListener('click', () => medicationModal.close());
medicationForm.addEventListener('submit', event => {
  event.preventDefault();
  const durationType = medicationDurationType.value;
  const intervalType = medicationIntervalType.value;
  const durationValue = durationType === 'ongoing' ? null : Number(medicationDurationValue.value);
  const intervalValue = Number(medicationIntervalValue.value);
  if (
    (durationType !== 'ongoing' && (!Number.isInteger(durationValue) || durationValue < 1)) ||
    !Number.isInteger(intervalValue) || intervalValue < 1 ||
    (intervalType === 'hours' && intervalValue > 24)
  ) {
    showToast('Revisa la duración y el intervalo del medicamento.', 'warn');
    return;
  }

  const medication = {
    id: `med-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: document.getElementById('medicationName').value.trim(),
    dose: document.getElementById('medicationDose').value.trim(),
    startDate: document.getElementById('medicationStartDate').value,
    startTime: document.getElementById('medicationStartTime').value,
    durationType,
    durationValue,
    intervalType,
    intervalValue
  };
  if (!medication.name || !medication.dose || !medication.startDate || !medication.startTime) return;

  appState.medications.push(medication);
  selectedHealthDate = medication.startDate;
  const startDate = parseDateKey(medication.startDate);
  healthCalendarMonth = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
  saveState(appState);
  renderAll();
  medicationModal.close();
  showToast('Medicamento guardado');
});

document.getElementById('medicationList').addEventListener('click', event => {
  const button = event.target.closest('[data-delete-medication]');
  if (!button) return;
  appState.medications = appState.medications.filter(medication => medication.id !== button.dataset.deleteMedication);
  const remainingIds = new Set(appState.medications.map(medication => medication.id));
  appState.medicationLogs = Object.fromEntries(
    Object.entries(appState.medicationLogs).filter(([key]) => remainingIds.has(key.split(':')[0]))
  );
  saveState(appState);
  renderAll();
  showToast('Medicamento eliminado');
});

document.getElementById('healthSelectedDateEntries').addEventListener('click', event => {
  const finalizeButton = event.target.closest('[data-finalize-cycle]');
  if (finalizeButton) {
    finalizeMenstrualCycle(finalizeButton.dataset.finalizeCycle);
    return;
  }

  const menstrualButton = event.target.closest('[data-mark-menstrual-day]');
  if (menstrualButton) {
    markMenstrualDay(menstrualButton.dataset.markMenstrualDay);
    return;
  }

  const button = event.target.closest('[data-medication-occurrence]');
  if (!button || button.disabled) return;
  const occurrenceKey = button.dataset.medicationOccurrence;
  if (appState.medicationLogs[occurrenceKey]) delete appState.medicationLogs[occurrenceKey];
  else appState.medicationLogs[occurrenceKey] = new Date().toISOString();
  saveState(appState);
  renderAll();
});

let selectedHealthDate = getLocalDateKey();
let healthCalendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
document.getElementById('healthCalendarGrid').addEventListener('click', event => {
  const button = event.target.closest('[data-health-calendar-date]');
  if (!button) return;
  selectedHealthDate = button.dataset.healthCalendarDate;
  renderHealthTracker();
});
document.getElementById('healthCalendarPrevBtn').addEventListener('click', () => {
  healthCalendarMonth = new Date(healthCalendarMonth.getFullYear(), healthCalendarMonth.getMonth() - 1, 1);
  renderHealthCalendarGrid();
});
document.getElementById('healthCalendarNextBtn').addEventListener('click', () => {
  healthCalendarMonth = new Date(healthCalendarMonth.getFullYear(), healthCalendarMonth.getMonth() + 1, 1);
  renderHealthCalendarGrid();
});

// -----------------------------------------------------------
// 6. LÓGICA DE ACTIVIDAD, RUTINAS Y RACHAS (SEMANAL Y MENSUAL)
// -----------------------------------------------------------
function isTodayActivityDone() {
  const todayKey = getLocalDateKey();
  return appState.completedActivityDates.includes(todayKey);
}

function getCompletedRoutineIds(dateKey) {
  const routineIds = (appState.activityLog || {})[dateKey];
  return Array.isArray(routineIds) ? routineIds : routineIds ? [routineIds] : [];
}

function getCompletedRoutineCount(dateKey) {
  const routineCount = getCompletedRoutineIds(dateKey).length;
  return routineCount || (appState.completedActivityDates.includes(dateKey) ? 1 : 0);
}

function recordRoutineCompletion(dateKey, routine) {
  const existing = (appState.activityHistory || []).find(entry =>
    entry.date === dateKey && entry.routineId === routine.id
  );
  appState.activityHistory = (appState.activityHistory || []).filter(entry =>
    entry.date !== dateKey || entry.routineId !== routine.id
  );
  appState.activityHistory.push({
    ...existing,
    date: dateKey,
    routineId: routine.id,
    routineName: routine.name,
    loggedAt: new Date().toISOString()
  });
}

function getRoutineActivityEntry(dateKey, routineId) {
  return (appState.activityHistory || []).find(entry =>
    entry.date === dateKey && entry.routineId === routineId
  );
}

function completeRoutineActivity(dateKey, routine, startedAt, finishedAt) {
  appState.activityLog = appState.activityLog || {};
  appState.activityLog[dateKey] = [...new Set([...getCompletedRoutineIds(dateKey), routine.id])];
  if (!appState.completedActivityDates.includes(dateKey)) {
    appState.completedActivityDates.push(dateKey);
  }
  appState.activityHistory = (appState.activityHistory || []).filter(entry =>
    entry.date !== dateKey || entry.routineId !== routine.id
  );
  appState.activityHistory.push({
    date: dateKey,
    routineId: routine.id,
    routineName: routine.name,
    startedAt,
    finishedAt,
    loggedAt: finishedAt
  });
}

function startRoutineActivity(routineId, dateKey = getLocalDateKey()) {
  if (dateKey !== getLocalDateKey() || isFutureDate(dateKey)) {
    showToast('Solo puedes empezar una rutina en el día de hoy.', 'warn');
    return;
  }
  const routine = appState.routines.find(item => item.id === routineId);
  if (!routine || getCompletedRoutineIds(dateKey).includes(routineId)) return;

  const existing = getRoutineActivityEntry(dateKey, routineId);
  if (existing?.startedAt) {
    showToast('Esta rutina ya fue empezada.', 'warn');
    return;
  }
  appState.activityHistory = (appState.activityHistory || []).filter(entry =>
    entry.date !== dateKey || entry.routineId !== routineId
  );
  appState.activityHistory.push({
    date: dateKey,
    routineId,
    routineName: routine.name,
    startedAt: new Date().toISOString(),
    loggedAt: null
  });
  saveState(appState);
  renderAll();
  showToast('Rutina empezada. ¡Tú puedes!');
}

function finishRoutineActivity(routineId, dateKey = getLocalDateKey()) {
  if (dateKey !== getLocalDateKey() || isFutureDate(dateKey)) {
    showToast('Solo puedes finalizar una rutina en el día de hoy.', 'warn');
    return;
  }
  const routine = appState.routines.find(item => item.id === routineId);
  const existing = getRoutineActivityEntry(dateKey, routineId);
  if (!routine || !existing?.startedAt) {
    showToast('Primero debes empezar la rutina.', 'warn');
    return;
  }
  const finishedAt = new Date().toISOString();
  if (Date.parse(finishedAt) < Date.parse(existing.startedAt)) {
    showToast('La hora de fin no puede ser anterior a la hora de inicio.', 'warn');
    return;
  }
  completeRoutineActivity(dateKey, routine, existing.startedAt, finishedAt);
  saveState(appState);
  renderAll();
  showToast('¡Rutina finalizada!');
}

function getLocalTimeInputValue(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime())
    ? ''
    : `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

const routineTimeModal = document.getElementById('routineTimeModal');
const routineTimeForm = document.getElementById('routineTimeForm');
let routineTimeEntry = null;

function openRoutineTimeModal(routineId, dateKey) {
  const routine = appState.routines.find(item => item.id === routineId);
  if (!routine || isFutureDate(dateKey)) return;
  const existing = getRoutineActivityEntry(dateKey, routineId);
  routineTimeEntry = { routineId, dateKey };
  document.getElementById('routineTimeModalTitle').textContent =
    dateKey === getLocalDateKey() ? 'Registrar horario' : `Registrar horario · ${formatHealthRecordDate(dateKey)}`;
  document.getElementById('routineTimeModalDescription').textContent = routine.name;
  document.getElementById('routineStartTimeInput').value = getLocalTimeInputValue(existing?.startedAt);
  document.getElementById('routineEndTimeInput').value = getLocalTimeInputValue(existing?.finishedAt);
  routineTimeModal.showModal();
}

document.getElementById('closeRoutineTimeModalBtn').addEventListener('click', () => routineTimeModal.close());
document.getElementById('cancelRoutineTimeModalBtn').addEventListener('click', () => routineTimeModal.close());
routineTimeModal.addEventListener('close', () => {
  routineTimeEntry = null;
  routineTimeForm.reset();
});

routineTimeForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!routineTimeEntry) return;
  const startTime = document.getElementById('routineStartTimeInput').value;
  const endTime = document.getElementById('routineEndTimeInput').value;
  if (!startTime || !endTime || startTime >= endTime) {
    showToast('La hora de fin debe ser posterior a la hora de inicio.', 'warn');
    return;
  }

  const { dateKey, routineId } = routineTimeEntry;
  const routine = appState.routines.find(item => item.id === routineId);
  if (!routine) {
    showToast('No se encontró la rutina seleccionada.', 'warn');
    return;
  }
  const startedAt = new Date(`${dateKey}T${startTime}:00`).toISOString();
  const finishedAt = new Date(`${dateKey}T${endTime}:00`).toISOString();
  completeRoutineActivity(dateKey, routine, startedAt, finishedAt);
  saveState(appState);
  routineTimeModal.close();
  renderAll();
  showToast('¡Rutina registrada con su horario!');
});

function removeRoutineCompletionFromHistory(dateKey, routineId) {
  appState.activityHistory = (appState.activityHistory || []).filter(entry =>
    entry.date !== dateKey || entry.routineId !== routineId
  );
}

function toggleRoutineActivity(routineId, dateKey = getLocalDateKey()) {
  if (isFutureDate(dateKey)) {
    showToast('No puedes registrar actividad en una fecha futura.', 'warn');
    return;
  }

  const routine = appState.routines.find(item => item.id === routineId);
  if (!routine) return;

  appState.activityLog = appState.activityLog || {};
  const completedRoutineIds = getCompletedRoutineIds(dateKey);

  if (completedRoutineIds.includes(routineId)) {
    const remainingRoutineIds = completedRoutineIds.filter(id => id !== routineId);
    if (remainingRoutineIds.length) {
      appState.activityLog[dateKey] = remainingRoutineIds;
    } else {
      delete appState.activityLog[dateKey];
      appState.completedActivityDates = appState.completedActivityDates.filter(date => date !== dateKey);
    }
    removeRoutineCompletionFromHistory(dateKey, routineId);
    showToast(dateKey === getLocalDateKey() ? 'Rutina de hoy desmarcada' : 'Rutina del día desmarcada');
  } else {
    appState.activityLog[dateKey] = [...completedRoutineIds, routineId];
    if (!appState.completedActivityDates.includes(dateKey)) {
      appState.completedActivityDates.push(dateKey);
    }
    recordRoutineCompletion(dateKey, routine);
    showToast(`¡Rutina completada! ${appState.activityLog[dateKey].length} en total`);
  }

  saveState(appState);
  renderAll();
}

// Calcula días cumplidos en la semana actual (Lunes a Domingo)
function getWeeklyStreakCount() {
  const now = new Date();
  const dayOfWeek = now.getDay(); // 0 Dom, 1 Lun ... 6 Sab
  const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

  const monday = new Date(now);
  monday.setDate(now.getDate() - diffToMonday);
  monday.setHours(0, 0, 0, 0);

  let count = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const key = getLocalDateKey(d);
    if (appState.completedActivityDates.includes(key)) {
      count++;
    }
  }
  return count;
}

// Convierte "AAAA-MM-DD" en Date local
function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function isRoutineScheduledOnDate(date) {
  const day = date.getDay() || 7;
  return appState.routines.some(routine => routine.days.includes(day));
}

// Los días sin rutina programada son descanso; un día programado sin completar corta la racha.
function getCurrentStreak() {
  const dates = new Set(appState.completedActivityDates);
  if (dates.size === 0) return 0;

  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  if (!dates.has(getLocalDateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  const firstLoggedDate = parseDateKey([...dates].sort()[0]);
  let count = 0;
  while (cursor >= firstLoggedDate) {
    if (dates.has(getLocalDateKey(cursor))) {
      count++;
    } else if (isRoutineScheduledOnDate(cursor)) {
      break;
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return count;
}

// Mejor racha histórica, ignorando los días de descanso y cortando en rutinas programadas omitidas.
function getBestStreak() {
  const completedDates = [...new Set(appState.completedActivityDates)].sort();
  if (completedDates.length === 0) return 0;

  const completedDateSet = new Set(completedDates);
  const cursor = parseDateKey(completedDates[0]);
  const lastLoggedDate = parseDateKey(completedDates[completedDates.length - 1]);
  let best = 0;
  let run = 0;

  while (cursor <= lastLoggedDate) {
    if (completedDateSet.has(getLocalDateKey(cursor))) {
      run++;
      best = Math.max(best, run);
    } else if (isRoutineScheduledOnDate(cursor)) {
      run = 0;
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return best;
}

// Fila de la semana actual: L M X J V S D
function renderWeekRow() {
  const el = document.getElementById('weekRow');
  if (!el) return;
  const now = new Date();
  const diffToMonday = now.getDay() === 0 ? 6 : now.getDay() - 1;
  const monday = new Date(now);
  monday.setDate(now.getDate() - diffToMonday);
  monday.setHours(0, 0, 0, 0);
  const todayKey = getLocalDateKey(now);
  const labels = ['L', 'M', 'Mi', 'J', 'V', 'S', 'D'];

  el.innerHTML = labels.map((label, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const key = getLocalDateKey(d);
    const count = getCompletedRoutineCount(key);
    const isToday = key === todayKey;
    const isSelected = key === selectedCalendarDate;
    let cls = 'relative min-w-0 min-h-[44px] flex-1 rounded-xl flex items-center justify-center text-xs font-bold border transition ';
    if (count) cls += 'bg-brand-600 text-white border-brand-600';
    else if (isToday) cls += 'bg-white text-brand-700 border-2 border-brand-500';
    else cls += 'bg-white text-slate-500 border-slate-200';
    if (isSelected) cls += ' ring-2 ring-brand-300 ring-offset-1';
    const countLabel = `${count} ${count === 1 ? 'rutina completada' : 'rutinas completadas'}`;
    const accessibleLabel = `${formatDisplayDate(d)}${count ? `, ${countLabel}` : ''}`;
    return `<button type="button" class="${cls}" data-calendar-date="${key}" aria-pressed="${isSelected}" aria-label="${accessibleLabel}" title="${accessibleLabel}"><span>${label}</span>${count > 1
      ? `<span class="absolute -top-1 -right-1 z-10 min-w-4 h-4 px-1 rounded-full bg-brand-100 text-brand-800 border border-brand-200 text-[9px] leading-none flex items-center justify-center">${count}</span>`
      : ''}</button>`;
  }).join('');
}

// Calcula días cumplidos en el mes calendario actual
function getMonthlyStreakCount() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const prefix = `${year}-${month}-`;

  return appState.completedActivityDates.filter(d => d.startsWith(prefix)).length;
}

// Selector de vista del calendario: 'week' (por defecto) o 'month'
let calendarView = 'week';
let selectedCalendarDate = getLocalDateKey();

function handleCalendarDateClick(event) {
  const button = event.target.closest('button[data-calendar-date]');
  if (!button) return;
  if (routineEntryDate && routineEntryDate !== button.dataset.calendarDate) {
    newRoutineForm.reset();
    isAdditionalExerciseFormOpen = false;
    isAdditionalExerciseFormInModal = false;
  }
  selectedCalendarDate = button.dataset.calendarDate;
  renderAll();
}

document.getElementById('weekRow').addEventListener('click', handleCalendarDateClick);
document.getElementById('miniCalendarGrid').addEventListener('click', handleCalendarDateClick);

function setCalendarView(view) {
  calendarView = view;
  document.getElementById('calWeekView').classList.toggle('hidden', view !== 'week');
  document.getElementById('calMonthView').classList.toggle('hidden', view !== 'month');
  document.querySelectorAll('[data-cal-view]').forEach(btn => {
    const active = btn.dataset.calView === view;
    btn.classList.toggle('bg-white', active);
    btn.classList.toggle('text-brand-700', active);
    btn.classList.toggle('shadow-sm', active);
    btn.classList.toggle('text-slate-500', !active);
  });
}

document.querySelectorAll('[data-cal-view]').forEach(btn => {
  btn.addEventListener('click', () => setCalendarView(btn.dataset.calView));
});
setCalendarView('week');

// Formulario Nueva Rutina
const newRoutineForm = document.getElementById('newRoutineForm');
const newRoutineModal = document.getElementById('newRoutineModal');
const routineDaysFieldset = document.getElementById('routineDaysFieldset');
const routineEntryDateTitle = document.getElementById('newRoutineTitle');
const routineFormInlineTitle = document.getElementById('routineFormInlineTitle');
const routineFormInlineContainer = document.getElementById('routineFormInlineContainer');
const routineEntrySection = document.getElementById('routineEntrySection');
const addExerciseBtn = document.getElementById('addExerciseBtn');
const routineFormModalContainer = document.getElementById('routineFormModalContainer');
const saveRoutineBtn = document.getElementById('saveRoutineBtn');
const cancelNewRoutineBtn = document.getElementById('cancelNewRoutineBtn');
const routineEntryTimeInputs = document.getElementById('routineEntryTimeInputs');
const routineEntryStartTimeInput = document.getElementById('routineEntryStartTimeInput');
const routineEntryEndTimeInput = document.getElementById('routineEntryEndTimeInput');
let routineEntryDate = null;
let editingRoutineId = null;
let isAdditionalExerciseFormOpen = false;
let isAdditionalExerciseFormInModal = false;

function configureRoutineForm(isInline, dateKey = null, useModalContainer = false) {
  if (isInline) editingRoutineId = null;
  routineEntryDate = isInline ? dateKey : null;
  routineDaysFieldset.classList.toggle('hidden', isInline);
  routineFormInlineTitle.classList.toggle('hidden', !isInline);
  routineEntryTimeInputs.classList.toggle('hidden', !isInline);
  [routineEntryStartTimeInput, routineEntryEndTimeInput].forEach(input => {
    input.disabled = !isInline;
    input.required = isInline;
    if (!isInline) input.value = '';
  });
  routineEntryDateTitle.textContent = editingRoutineId
    ? 'Editar Rutina'
    : isInline ? 'Agregar ejercicio' : 'Agregar Nueva Rutina';
  saveRoutineBtn.textContent = isInline
    ? 'Registrar entrenamiento'
    : editingRoutineId ? 'Guardar cambios' : 'Guardar Rutina';
  cancelNewRoutineBtn.textContent = isInline && !useModalContainer ? 'Limpiar' : 'Cancelar';
  const container = useModalContainer || !isInline
    ? routineFormModalContainer
    : routineFormInlineContainer;
  if (newRoutineForm.parentElement !== container) container.append(newRoutineForm);
}

function hasProgrammedRoutineOnDate(dateKey) {
  const weekday = parseDateKey(dateKey).getDay() || 7;
  return appState.routines.some(routine => (routine.days || []).includes(weekday));
}

function openNewRoutineModal() {
  editingRoutineId = null;
  newRoutineForm.reset();
  isAdditionalExerciseFormOpen = false;
  isAdditionalExerciseFormInModal = false;
  configureRoutineForm(false);
  newRoutineModal.showModal();
}

function openEditRoutineModal(id) {
  const routine = appState.routines.find(item => item.id === id);
  if (!routine) return;

  isAdditionalExerciseFormOpen = false;
  isAdditionalExerciseFormInModal = false;
  editingRoutineId = id;
  configureRoutineForm(false);
  document.getElementById('routineNameInput').value = routine.name;
  document.getElementById('routineWarmupInput').value = routine.warmup;
  document.getElementById('routineMainInput').value = routine.main;
  document.getElementById('routineCooldownInput').value = routine.cooldown;
  const routineDays = new Set(routine.days || []);
  newRoutineForm.querySelectorAll('input[name="routineDays"]').forEach(input => {
    input.checked = routineDays.has(Number(input.value));
  });
  newRoutineModal.showModal();
}

document.getElementById('toggleNewRoutineFormBtn').addEventListener('click', () => openNewRoutineModal());
addExerciseBtn.addEventListener('click', () => {
  if (isFutureDate(selectedCalendarDate)) return;
  newRoutineForm.reset();
  isAdditionalExerciseFormOpen = true;
  isAdditionalExerciseFormInModal = true;
  configureRoutineForm(true, selectedCalendarDate, true);
  newRoutineModal.showModal();
});
const closeNewRoutineModal = () => {
  newRoutineModal.close();
};
document.getElementById('closeNewRoutineModalBtn').addEventListener('click', closeNewRoutineModal);
cancelNewRoutineBtn.addEventListener('click', () => {
  if (routineEntryDate) {
    if (newRoutineModal.open) {
      newRoutineModal.close();
      return;
    }
    newRoutineForm.reset();
    if (hasProgrammedRoutineOnDate(routineEntryDate)) {
      isAdditionalExerciseFormOpen = false;
      isAdditionalExerciseFormInModal = false;
      routineEntryDate = null;
      renderAll();
    }
    return;
  }
  closeNewRoutineModal();
});
newRoutineModal.addEventListener('close', () => {
  newRoutineForm.reset();
  routineEntryDate = null;
  editingRoutineId = null;
  isAdditionalExerciseFormOpen = false;
  isAdditionalExerciseFormInModal = false;
  if (appState) renderAll();
});

newRoutineForm.addEventListener('submit', function (e) {
  e.preventDefault();
  if (routineEntryDate && isFutureDate(routineEntryDate)) {
    showToast('No puedes registrar actividad en una fecha futura.', 'warn');
    return;
  }

  const name = document.getElementById('routineNameInput').value.trim();
  const warmup = document.getElementById('routineWarmupInput').value.trim();
  const main = document.getElementById('routineMainInput').value.trim();
  const cooldown = document.getElementById('routineCooldownInput').value.trim();
  const entryDate = routineEntryDate;
  const startTime = routineEntryStartTimeInput.value;
  const endTime = routineEntryEndTimeInput.value;
  const days = [...newRoutineForm.querySelectorAll('input[name="routineDays"]:checked')]
    .map(input => Number(input.value));

  if (!name || !warmup || !main || !cooldown) return;
  if (entryDate && (!startTime || !endTime || startTime >= endTime)) {
    showToast('La hora de fin debe ser posterior a la hora de inicio.', 'warn');
    return;
  }

  if (editingRoutineId) {
    const routine = appState.routines.find(item => item.id === editingRoutineId);
    if (!routine) {
      showToast('No se encontró la rutina que quieres editar.', 'warn');
      return;
    }

    Object.assign(routine, { name, warmup, main, cooldown, days });
    saveState(appState);
    newRoutineModal.close();
    showToast('Rutina actualizada');
    return;
  }

  const newRut = {
    id: 'rut-' + Date.now(),
    name,
    warmup,
    main,
    cooldown,
    days: entryDate ? [] : days,
    ...(entryDate ? { date: entryDate } : {})
  };

  appState.routines.push(newRut);
  if (entryDate) {
    const startedAt = new Date(`${entryDate}T${startTime}:00`).toISOString();
    const finishedAt = new Date(`${entryDate}T${endTime}:00`).toISOString();
    completeRoutineActivity(entryDate, newRut, startedAt, finishedAt);
  } else {
    appState.selectedRoutineId = newRut.id;
  }
  saveState(appState);

  if (entryDate) {
    newRoutineForm.reset();
    isAdditionalExerciseFormOpen = false;
    isAdditionalExerciseFormInModal = false;
    routineEntryDate = null;
  }
  if (newRoutineModal.open) newRoutineModal.close();
  else renderAll();
  showToast(entryDate ? 'Entrenamiento registrado para ese día' : 'Nueva rutina agregada y seleccionada');
});

function toggleRoutineDay(id, day) {
  const routine = appState.routines.find(item => item.id === id);
  if (!routine) return;

  routine.days = Array.isArray(routine.days) ? routine.days : [];
  routine.days = routine.days.includes(day)
    ? routine.days.filter(scheduledDay => scheduledDay !== day)
    : [...routine.days, day].sort((a, b) => a - b);
  saveState(appState);
  renderAll();
}

function deleteRoutine(id) {
  if (appState.routines.length <= 1) {
    showToast('Debes mantener al menos 1 rutina disponible', 'warn');
    return;
  }
  appState.routines = appState.routines.filter(r => r.id !== id);
  if (appState.selectedRoutineId === id) {
    appState.selectedRoutineId = appState.routines[0].id;
  }
  saveState(appState);
  renderAll();
  showToast('Rutina eliminada');
}

// -----------------------------------------------------------
// 7. NOTIFICACIONES WEB Y GENERADOR DE ARCHIVO .ICS
// -----------------------------------------------------------
const notifModal = document.getElementById('notificationsModal');
document.getElementById('openNotificationsBtn').addEventListener('click', () => {
  updateNotificationStatusUI();
  document.getElementById('waterStartTime').value = appState.reminders.waterStart || '09:00';
  document.getElementById('activityTime').value = appState.reminders.activityTime || '18:30';
  notifModal.classList.remove('hidden');
});
document.getElementById('closeNotificationsBtn').addEventListener('click', () => {
  notifModal.classList.add('hidden');
});
notifModal.addEventListener('click', (e) => {
  if (e.target === notifModal) notifModal.classList.add('hidden');
});

function updateNotificationStatusUI() {
  const badge = document.getElementById('browserPermBadge');
  const dot = document.getElementById('notifStatusDot');

  if (!('Notification' in window)) {
    badge.textContent = 'No soportado';
    badge.className = 'px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-700';
    return;
  }

  if (Notification.permission === 'granted') {
    badge.textContent = 'Activas';
    badge.className = 'px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800';
    dot.className = 'w-2 h-2 rounded-full bg-emerald-500';
  } else if (Notification.permission === 'denied') {
    badge.textContent = 'Bloqueadas';
    badge.className = 'px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800';
    dot.className = 'w-2 h-2 rounded-full bg-rose-500';
  } else {
    badge.textContent = 'Pendiente';
    badge.className = 'px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800';
    dot.className = 'w-2 h-2 rounded-full bg-amber-400';
  }
}

document.getElementById('requestNotifPermBtn').addEventListener('click', async () => {
  if (!('Notification' in window)) {
    showToast('Este navegador no soporta Notification API. Usa el archivo .ics', 'warn');
    return;
  }
  const perm = await Notification.requestPermission();
  updateNotificationStatusUI();
  if (perm === 'granted') {
    showToast('¡Notificaciones activadas!');
  } else {
    showToast('Permiso no concedido. Puedes usar los recordatorios .ics', 'warn');
  }
});

document.getElementById('testNotifBtn').addEventListener('click', () => {
  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification('3-Pilares 💧', {
      body: `Llevas ${getTodayWater()} / 2500 ml de agua hoy. ¡Sigue así!`
    });
    showToast('Notificación enviada al sistema');
  } else {
    showToast('Primero activa el permiso o descarga el calendario .ics', 'warn');
  }
});

document.getElementById('saveReminderPrefsBtn').addEventListener('click', () => {
  appState.reminders.waterStart = document.getElementById('waterStartTime').value || '09:00';
  appState.reminders.activityTime = document.getElementById('activityTime').value || '18:30';
  saveState(appState);
  showToast('Horarios de recordatorio guardados');
});

// Genera un archivo .ICS real con eventos recurrentes diarios y mensuales
document.getElementById('downloadIcsBtn').addEventListener('click', () => {
  const waterStart = document.getElementById('waterStartTime').value || '09:00';
  const activityTime = document.getElementById('activityTime').value || '18:30';

  const [wHour, wMin] = waterStart.split(':').map(Number);
  const [aHour, aMin] = activityTime.split(':').map(Number);

  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const dateStamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;

  function formatIcsTime(h, m) {
    return `${dateStamp}T${pad(h % 24)}${pad(m)}00`;
  }

  // 4 bloques de hidratación cada 3 horas a partir de la hora de inicio
  const waterOffsets = [0, 3, 6, 9];
  let waterEvents = '';
  waterOffsets.forEach((offset, idx) => {
    const startStr = formatIcsTime(wHour + offset, wMin);
    const endStr = formatIcsTime(wHour + offset, (wMin + 15) % 60);
    waterEvents += `BEGIN:VEVENT
UID:agua-bloque-${idx + 1}-${Date.now()}@miseguimientodiario.app
DTSTAMP:${dateStamp}T080000Z
DTSTART:${startStr}
DTEND:${endStr}
SUMMARY:💧 Hidratación (${(idx + 1) * 500} / 2500 ml)
DESCRIPTION:Toma un vaso o botella de agua y regístralo en 3-Pilares (tope 2500 ml).
RRULE:FREQ=DAILY
BEGIN:VALARM
TRIGGER:-PT0M
ACTION:DISPLAY
DESCRIPTION:Hora de tomar agua
END:VALARM
END:VEVENT
`;
  });

  const actStart = formatIcsTime(aHour, aMin);
  const actEnd = formatIcsTime(aHour, (aMin + 30) % 60);

  // Primer día del próximo mes a las 08:30 para chequeo mensual
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const monthlyStamp = `${nextMonth.getFullYear()}${pad(nextMonth.getMonth() + 1)}01`;

  const icsContent = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//3-Pilares//PWA Tracker//ES
CALSCALE:GREGORIAN
METHOD:PUBLISH
${waterEvents}BEGIN:VEVENT
UID:actividad-diaria-${Date.now()}@miseguimientodiario.app
DTSTAMP:${dateStamp}T080000Z
DTSTART:${actStart}
DTEND:${actEnd}
SUMMARY:🔥 Rutina Física del Día
DESCRIPTION:Completa tu calentamiento, bloque principal y enfriamiento, y marca tu racha en la app.
RRULE:FREQ=DAILY
BEGIN:VALARM
TRIGGER:-PT0M
ACTION:DISPLAY
DESCRIPTION:Momento de tu rutina física diaria
END:VALARM
END:VEVENT
BEGIN:VEVENT
UID:chequeo-mensual-${Date.now()}@miseguimientodiario.app
DTSTAMP:${dateStamp}T080000Z
DTSTART:${monthlyStamp}T083000
DTEND:${monthlyStamp}T084500
SUMMARY:📏 Chequeo Mensual de Salud (IMC, ICC, ICA)
DESCRIPTION:Registra altura, peso, cintura y cadera en 3-Pilares para evaluar tu evolución mensual.
RRULE:FREQ=MONTHLY;BYMONTHDAY=1
BEGIN:VALARM
TRIGGER:-PT0M
ACTION:DISPLAY
DESCRIPTION:Chequeo mensual de medidas corporales
END:VALARM
END:VEVENT
END:VCALENDAR`;

  const blob = new Blob([icsContent.replace(/\n/g, '\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'recordatorios-seguimiento-diario.ics';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  showToast('Archivo .ics descargado. Ábrelo para añadir a tu calendario');
});

// -----------------------------------------------------------
// 8. NAVEGACIÓN ENTRE PESTAÑAS
// -----------------------------------------------------------
const navButtons = document.querySelectorAll('.nav-btn');
const tabSections = {
  resumen: document.getElementById('tab-resumen'),
  salud: document.getElementById('tab-salud'),
  actividad: document.getElementById('tab-actividad'),
  finanzas: document.getElementById('tab-finanzas')
};

function switchTab(tabName) {
  Object.entries(tabSections).forEach(([key, section]) => {
    if (key === tabName) {
      section.classList.remove('hidden');
    } else {
      section.classList.add('hidden');
    }
  });

  navButtons.forEach(btn => {
    const isTarget = btn.dataset.tab === tabName;
    const isDesktopNav = btn.closest('header nav') !== null;

    if (isDesktopNav) {
      if (isTarget) {
        btn.className = 'nav-btn px-4 py-2 rounded-xl text-xs font-bold text-brand-700 bg-white shadow-xs transition';
      } else {
        btn.className = 'nav-btn px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 transition';
      }
    } else {
      if (isTarget) {
        btn.className = 'nav-btn flex-1 min-h-[44px] flex flex-col items-center justify-center py-1.5 rounded-2xl text-brand-600 font-bold bg-brand-50/70 transition';
      } else {
        btn.className = 'nav-btn flex-1 min-h-[44px] flex flex-col items-center justify-center py-1.5 rounded-2xl text-slate-400 font-medium transition';
      }
    }
  });

  window.scrollTo(0, 0);
}

navButtons.forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// -----------------------------------------------------------
// 9. RENDERIZADO COMPLETO DE LA INTERFAZ
// -----------------------------------------------------------
function renderAll() {
  const now = new Date();
  document.getElementById('headerDateLabel').textContent = formatDisplayDate(now);

  const waterToday = getTodayWater();
  const waterPct = Math.min(100, Math.round((waterToday / WATER_CAP_ML) * 100));
  const activityDone = isTodayActivityDone();
  const weeklyStreak = getWeeklyStreakCount();
  const monthlyStreak = getMonthlyStreakCount();
  const currentStreak = getCurrentStreak();
  const todayDay = now.getDay() || 7;
  const savedRoutines = appState.routines.filter(routine => !routine.date);
  const scheduledToday = savedRoutines.filter(routine => routine.days.includes(todayDay));
  const storedSelection = savedRoutines.find(r => r.id === appState.selectedRoutineId);
  const selectedRoutine = scheduledToday.length
    ? scheduledToday.find(routine => routine.id === storedSelection?.id) || scheduledToday[0]
    : storedSelection || savedRoutines[0];
  if (selectedRoutine && appState.selectedRoutineId !== selectedRoutine.id) {
    appState.selectedRoutineId = selectedRoutine.id;
    saveState(appState);
  }
  const completedRoutineIdsToday = getCompletedRoutineIds(getLocalDateKey(now));
  const completedTodayCount = getCompletedRoutineCount(getLocalDateKey(now));
  const latestHealth = appState.healthRecords[0] || null;

  // --- RENDER PESTAÑA RESUMEN ---
  const dailyScore = Math.round((waterPct * 0.5) + (activityDone ? 50 : 0));
  document.getElementById('heroWaterPercent').textContent = `${waterPct}%`;
  document.getElementById('heroWaterText').textContent = `${waterToday} / ${WATER_CAP_ML} ml`;
  document.getElementById('heroActivityText').textContent = activityDone ? 'Completada ✓' : 'Pendiente';
  document.getElementById('heroCurrentStreak').textContent = currentStreak;

  if (dailyScore === 100) {
    document.getElementById('summaryMotivation').textContent = '¡Objetivo del día 100% cumplido! Excelente constancia.';
  } else if (dailyScore >= 50) {
    document.getElementById('summaryMotivation').textContent = '¡Vas por muy buen camino hoy! Sigue sumando.';
  } else {
    document.getElementById('summaryMotivation').textContent = 'Cada vaso de agua y cada sesión cuentan.';
  }

  document.getElementById('summaryWaterFraction').textContent = `${waterToday} / ${WATER_CAP_ML} ml`;
  document.getElementById('summaryWaterBar').style.width = `${waterPct}%`;
  const remaining = Math.max(0, WATER_CAP_ML - waterToday);
  document.getElementById('summaryWaterRemaining').textContent = remaining === 0
    ? '¡Meta diaria alcanzada!'
    : `Faltan ${remaining} ml para el tope`;

  document.getElementById('summaryRoutineName').textContent = 'Rutinas realizadas';
  const badgeEl = document.getElementById('summaryActivityBadge');

  const activityTotalToday = Math.max(scheduledToday.length, completedTodayCount);
  badgeEl.textContent = `${completedTodayCount}/${activityTotalToday}`;
  if (scheduledToday.length > 1 && completedTodayCount > 0) {
    badgeEl.className = 'px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800';
  } else if (scheduledToday.length > 1) {
    badgeEl.className = 'px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-100 text-rose-800';
  } else if (completedTodayCount > 0 && completedTodayCount >= activityTotalToday) {
    badgeEl.className = 'px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800';
  } else if (scheduledToday.length > 0) {
    badgeEl.className = 'px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800';
  } else {
    badgeEl.className = 'px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-600';
  }

  document.getElementById('summaryCurrentStreak').textContent = currentStreak;
  document.getElementById('summaryWeeklyStreak').textContent = weeklyStreak;

  const heroHealthRiskBadge = document.getElementById('heroHealthRiskBadge');
  if (latestHealth) {
    heroHealthRiskBadge.textContent = latestHealth.riskLevel;
    heroHealthRiskBadge.className =
      `shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${latestHealth.riskBadgeClass}`;
    document.getElementById('summaryLastCheckDate').textContent =
      `Registrado el ${formatHealthRecordDate(latestHealth.date)}`;
    const riskBadge = document.getElementById('summaryRiskBadge');
    riskBadge.textContent = latestHealth.riskLevel;
    riskBadge.className = `px-2.5 py-1 rounded-full text-xs font-bold ${latestHealth.riskBadgeClass}`;

    document.getElementById('summaryImcVal').textContent = latestHealth.imc;
    document.getElementById('summaryImcCat').textContent = latestHealth.imcCategory;
    document.getElementById('summaryIccVal').textContent = latestHealth.icc;
    document.getElementById('summaryIcaVal').textContent = latestHealth.ica;
  } else {
    heroHealthRiskBadge.textContent = 'Sin datos';
    heroHealthRiskBadge.className = 'shrink-0 rounded-full bg-white/20 px-2.5 py-1 text-xs font-bold';
    document.getElementById('summaryLastCheckDate').textContent = 'Sin registros aún';
    document.getElementById('summaryRiskBadge').textContent = 'Sin datos';
    document.getElementById('summaryImcVal').textContent = '--';
    document.getElementById('summaryIccVal').textContent = '--';
    document.getElementById('summaryIcaVal').textContent = '--';
  }

  renderSummaryHealthTracker();

  // --- RENDER PESTAÑA SALUD ---
  document.getElementById('waterCurrentDisplay').textContent = `${waterToday} ml`;
  document.getElementById('waterPercentDisplay').textContent = `${waterPct}% completado`;
  const circumference = 314.16;
  const offset = circumference - (waterPct / 100) * circumference;
  document.getElementById('waterRingProgress').style.strokeDashoffset = offset;
  renderWaterHistory();

  if (latestHealth) {
    document.getElementById('latestHealthResultCard').classList.remove('hidden');
    const hTag = document.getElementById('healthRiskTag');
    hTag.textContent = latestHealth.riskLevel;
    hTag.className = `px-2.5 py-0.5 rounded-full text-xs font-bold ${latestHealth.riskBadgeClass}`;

    const imcColorClass = latestHealth.imcCategory === 'Normal' ? 'text-emerald-700' : 'text-rose-700';
    const iccColorClass = latestHealth.iccStatus === 'Óptimo' ? 'text-emerald-700' : 'text-rose-700';
    const icaColorClass = latestHealth.icaStatus === 'Óptimo' ? 'text-emerald-700' : 'text-rose-700';

    document.getElementById('resImc').className = `text-base font-extrabold ${imcColorClass}`;
    document.getElementById('resImc').textContent = latestHealth.imc;
    document.getElementById('resImcLabel').className = `text-[10px] ${imcColorClass}`;
    document.getElementById('resImcLabel').textContent = latestHealth.imcCategory;
    document.getElementById('resIcc').className = `text-base font-extrabold ${iccColorClass}`;
    document.getElementById('resIcc').textContent = latestHealth.icc;
    document.getElementById('resIccLabel').className = `text-[10px] ${iccColorClass}`;
    document.getElementById('resIccLabel').textContent = latestHealth.iccStatus;
    document.getElementById('resIca').className = `text-base font-extrabold ${icaColorClass}`;
    document.getElementById('resIca').textContent = latestHealth.ica;
    document.getElementById('resIcaLabel').className = `text-[10px] ${icaColorClass}`;
    document.getElementById('resIcaLabel').textContent = latestHealth.icaStatus;
    // Prellenar altura si el formulario está vacío para comodidad
    const hInput = document.getElementById('inputHeight');
    if (!hInput.value) hInput.value = latestHealth.height;
  } else {
    document.getElementById('latestHealthResultCard').classList.add('hidden');
  }

  const historyContainer = document.getElementById('healthHistoryList');
  if (appState.healthRecords.length === 0) {
    historyContainer.innerHTML = `<p class="text-xs text-slate-400 text-center py-3">Aún no hay mediciones mensuales registradas.</p>`;
  } else {
    const records = [...appState.healthRecords].sort((a, b) => b.date.localeCompare(a.date));
    const renderHealthRecords = items => items.map(rec => `
          <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-2">
            <div>
              <div class="flex items-center gap-2">
                <span class="text-xs font-bold text-slate-800">${formatHealthRecordDate(rec.date)}</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${rec.riskBadgeClass}">${rec.riskLevel}</span>
              </div>
              <div class="text-[11px] text-slate-500 mt-1">
                Peso: <strong>${rec.weight}kg</strong> · IMC: <strong>${rec.imc}</strong> · ICC: <strong>${rec.icc}</strong> · ICA: <strong>${rec.ica}</strong>
              </div>
            </div>
            <button type="button" onclick="deleteHealthRecord('${rec.id}')" title="Eliminar"
              class="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition text-xs font-bold">
              ✕
            </button>
          </div>
        `).join('');
    const recentRecords = records.slice(0, 3);
    const olderRecords = records.slice(3);

    historyContainer.innerHTML = `
      ${renderHealthRecords(recentRecords)}
      ${olderRecords.length ? `
        <details class="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
          <summary class="cursor-pointer text-xs font-semibold text-brand-700">
            Ver más (${olderRecords.length} ${olderRecords.length === 1 ? 'medición' : 'mediciones'})
          </summary>
          <div class="mt-2.5 space-y-2.5">${renderHealthRecords(olderRecords)}</div>
        </details>
      ` : ''}
    `;
  }

  renderHealthTracker();

  // --- RENDER PESTAÑA ACTIVIDAD ---
  document.getElementById('actWeeklyCount').textContent = weeklyStreak;
  document.getElementById('actMonthlyCount').textContent = monthlyStreak;
  document.getElementById('actStreakCurrent').textContent = currentStreak;
  document.getElementById('actStreakRecord').textContent = getBestStreak();
  renderWeekRow();
  document.getElementById('calendarMonthTitle').textContent = now.toLocaleDateString('es-ES', { month: 'short', year: 'numeric' });

  // Mini calendario del mes
  const calGrid = document.getElementById('miniCalendarGrid');
  const year = now.getFullYear();
  const month = now.getMonth();
  const firstDayOfMonth = new Date(year, month, 1).getDay(); // 0 Dom .. 6 Sab
  const startOffset = firstDayOfMonth === 0 ? 6 : firstDayOfMonth - 1;
  const totalDays = new Date(year, month + 1, 0).getDate();
  const todayDateNum = now.getDate();

  let calHtml = '';
  for (let empty = 0; empty < startOffset; empty++) {
    calHtml += `<div class="h-8"></div>`;
  }
  for (let d = 1; d <= totalDays; d++) {
    const dKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const count = getCompletedRoutineCount(dKey);
    const isToday = d === todayDateNum;
    const isSelected = dKey === selectedCalendarDate;
    const dayDate = parseDateKey(dKey);

    let cellClass = 'relative w-full min-h-[44px] rounded-lg flex items-center justify-center text-xs font-semibold transition ';
    if (count) {
      cellClass += 'bg-brand-600 text-white font-bold shadow-xs';
    } else if (isToday) {
      cellClass += 'bg-brand-50 text-brand-700 border-2 border-brand-500 font-bold';
    } else {
      cellClass += 'bg-slate-50 text-slate-600';
    }
    if (isSelected) cellClass += ' ring-2 ring-brand-300 ring-offset-1';
    const countLabel = `${count} ${count === 1 ? 'rutina completada' : 'rutinas completadas'}`;
    const accessibleLabel = `${formatDisplayDate(dayDate)}${count ? `, ${countLabel}` : ''}`;
    calHtml += `<button type="button" class="${cellClass}" data-calendar-date="${dKey}" aria-pressed="${isSelected}" aria-label="${accessibleLabel}" title="${accessibleLabel}"><span>${d}</span>${count > 1
      ? `<span class="absolute -top-1 -right-1 z-10 min-w-4 h-4 px-1 rounded-full bg-brand-100 text-brand-800 border border-brand-200 text-[9px] leading-none flex items-center justify-center">${count}</span>`
      : ''}</button>`;
  }
  calGrid.innerHTML = calHtml;

  // Rutinas del día seleccionado y rutinas adicionales de hoy
  const selectedDate = parseDateKey(selectedCalendarDate);
  const selectedDateIsToday = selectedCalendarDate === getLocalDateKey(now);
  const selectedDateIsFuture = isFutureDate(selectedCalendarDate, getLocalDateKey(now));
  const selectedDateDay = selectedDate.getDay() || 7;
  const scheduledSelectedDate = savedRoutines.filter(routine => routine.days.includes(selectedDateDay));
  const completedRoutineIdsSelectedDate = getCompletedRoutineIds(selectedCalendarDate);
  const oneTimeSelectedDate = appState.routines.filter(routine => routine.date === selectedCalendarDate);
  const routinesForSelectedDate = [
    ...scheduledSelectedDate,
    ...oneTimeSelectedDate
  ];
  const hasScheduledRoutines = scheduledSelectedDate.length > 0;

  const selectedDateLabel = selectedDateIsToday ? 'Hoy' : formatDisplayDate(selectedDate);
  document.getElementById('selectedRoutineDateLabel').textContent =
    selectedDateLabel.charAt(0).toLocaleUpperCase('es-ES') + selectedDateLabel.slice(1);
  document.getElementById('selectedRoutineDateTitle').textContent = scheduledSelectedDate.length
    ? 'Rutinas programadas'
    : 'Día sin rutina programada';
  document.getElementById('todayScheduledRoutines').textContent = scheduledSelectedDate.length
    ? `${scheduledSelectedDate.length} ${scheduledSelectedDate.length === 1 ? 'rutina programada' : 'rutinas programadas'} para este día.${selectedDateIsFuture ? ' Podrás marcarlas cuando llegue la fecha.' : ''}`
    : '';
  document.getElementById('noScheduledRoutineText').textContent = selectedDateIsFuture
    ? 'No puedes registrar actividad en una fecha futura.'
    : 'Descanso. Si entrenaste igual, registra tu entrenamiento y el día se marcará como completo.';
  document.getElementById('noScheduledRoutineMessage').classList.toggle('hidden', hasScheduledRoutines);
  const showAdditionalExerciseModal = !selectedDateIsFuture &&
    hasScheduledRoutines &&
    isAdditionalExerciseFormOpen &&
    isAdditionalExerciseFormInModal &&
    routineEntryDate === selectedCalendarDate;
  const showInlineRoutineForm = !selectedDateIsFuture && !hasScheduledRoutines;
  routineEntrySection.classList.toggle('hidden', selectedDateIsFuture);
  addExerciseBtn.classList.toggle('hidden', !hasScheduledRoutines || selectedDateIsFuture || showAdditionalExerciseModal);
  routineFormInlineContainer.classList.toggle('hidden', !showInlineRoutineForm);
  configureRoutineForm(
    showInlineRoutineForm || showAdditionalExerciseModal,
    selectedCalendarDate,
    showAdditionalExerciseModal
  );

  const todayRoutinesList = document.getElementById('todayRoutinesList');
  todayRoutinesList.innerHTML = renderTodayRoutineCards(
    routinesForSelectedDate,
    completedRoutineIdsSelectedDate,
    selectedCalendarDate
  );
  const routinesForSelectedDateIds = new Set(routinesForSelectedDate.map(routine => routine.id));
  const otherRoutines = savedRoutines.filter(routine => !routinesForSelectedDateIds.has(routine.id));
  const otherRoutinesSection = document.getElementById('otherRoutinesSection');
  otherRoutinesSection.classList.toggle('hidden', otherRoutines.length === 0);
  document.getElementById('otherRoutinesCount').textContent = otherRoutines.length;
  document.getElementById('otherRoutinesList').innerHTML =
    renderTodayRoutineCards(otherRoutines, completedRoutineIdsSelectedDate, selectedCalendarDate);

  // Lista de rutinas guardadas
  const routinesList = document.getElementById('routinesListContainer');
  const expandedRoutineIds = new Set(
    [...routinesList.querySelectorAll('details[data-routine-id][open]')].map(details => details.dataset.routineId)
  );
  routinesList.innerHTML = savedRoutines.map(r => {
    const isActive = r.id === selectedRoutine?.id;
    return `
      <article class="rounded-2xl border ${isActive ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200/80 bg-slate-50/60'} p-3.5 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div class="flex min-w-0 items-center gap-2">
            <h4 class="truncate text-xs font-bold text-slate-900">${r.name}</h4>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <button type="button" onclick="openEditRoutineModal('${r.id}')" title="Editar rutina"
              aria-label="Editar ${r.name}"
              class="px-2 py-1 rounded-lg text-[10px] font-semibold text-brand-700 hover:bg-brand-100 transition">Editar</button>
            <button type="button" onclick="deleteRoutine('${r.id}')" title="Eliminar rutina"
              class="p-1 text-slate-400 hover:text-rose-600 text-xs font-bold">✕</button>
          </div>
        </div>
        <div>
          <div class="flex flex-wrap gap-1">
            ${WEEK_DAYS.map(day => {
      const active = r.days.includes(day.value);
      return `<button type="button" onclick="toggleRoutineDay('${r.id}', ${day.value})"
                  aria-pressed="${active}" aria-label="${active ? 'Quitar' : 'Programar'} ${day.label} para ${r.name}"
                  class="px-2 py-1 rounded-lg text-[10px] font-semibold transition ${active
          ? 'bg-brand-600 text-white'
          : 'bg-white border border-slate-200 text-slate-500 hover:bg-brand-50'}">${day.label}</button>`;
    }).join('')}
          </div>
        </div>
        <details data-routine-id="${r.id}" ${expandedRoutineIds.has(r.id) ? 'open' : ''}
          class="group border-t border-slate-200/70 pt-2">
          <summary class="flex cursor-pointer list-none items-center justify-between gap-2 text-[11px] font-semibold text-brand-700">
            <span>Ver ejercicios</span>
            <svg class="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6" />
            </svg>
          </summary>
          <div class="mt-3 space-y-3">
          <div>
            <p class="text-[10px] font-semibold text-amber-700 mb-1">Calentamiento</p>
            <ul class="list-disc pl-5 space-y-0.5 text-[11px] leading-relaxed text-slate-600">${renderRoutineItems(r.warmup)}</ul>
          </div>
          <div>
            <p class="text-[10px] font-semibold text-brand-700 mb-1">Ejercicio</p>
            <ul class="list-disc pl-5 space-y-0.5 text-[11px] leading-relaxed text-slate-600">${renderRoutineItems(r.main)}</ul>
          </div>
          <div>
            <p class="text-[10px] font-semibold text-water-700 mb-1">Enfriamiento</p>
            <ul class="list-disc pl-5 space-y-0.5 text-[11px] leading-relaxed text-slate-600">${renderRoutineItems(r.cooldown)}</ul>
          </div>
          </div>
        </details>
      </article>`;
  }).join('');

  renderExerciseHistory();
  updateNotificationStatusUI();
}

function renderExerciseHistory() {
  const historyList = document.getElementById('exerciseHistoryList');
  const history = [...(appState.activityHistory || [])].sort((a, b) =>
    b.date.localeCompare(a.date) || (Date.parse(b.loggedAt) || 0) - (Date.parse(a.loggedAt) || 0)
  );

  if (!history.length) {
    historyList.innerHTML = '<p class="text-xs text-slate-400 text-center py-3">Aún no hay ejercicios registrados.</p>';
    return;
  }

  const entriesByDate = new Map();
  history.forEach(entry => {
    if (!entriesByDate.has(entry.date)) entriesByDate.set(entry.date, []);
    entriesByDate.get(entry.date).push(entry);
  });

  const groupedHistory = [...entriesByDate.entries()];
  const renderHistoryGroups = groups => groups.map(([date, entries]) => {
    const durations = entries.map(getActivityDurationSeconds).filter(duration => duration !== null);
    const durationLabel = durations.length
      ? `~${formatActivityDuration(durations.reduce((total, duration) => total + duration, 0))}`
      : 'Duración no registrada';
    return `
      <article class="p-3 rounded-2xl bg-slate-50 border border-slate-200/70">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-bold text-slate-800">${formatHealthRecordDate(date)}</span>
          <span class="text-[10px] font-semibold text-slate-500">${durationLabel}</span>
        </div>
        <div class="mt-2 space-y-1.5">
          ${entries.map(entry => `
            <div class="flex items-start justify-between gap-3 text-[11px]">
              <span class="min-w-0 break-words text-slate-700">${entry.routineName}</span>
              <span class="shrink-0 text-right text-slate-500">${entry.startedAt
        ? `Inicio ${formatActivityLoggedTime(entry.startedAt)} · ${entry.finishedAt
          ? `Fin ${formatActivityLoggedTime(entry.finishedAt)}`
          : 'En curso'}`
        : formatActivityLoggedTime(entry.loggedAt)}</span>
            </div>
          `).join('')}
        </div>
      </article>
    `;
  }).join('');

  const recentHistory = groupedHistory.slice(0, 3);
  const olderHistory = groupedHistory.slice(3);
  historyList.innerHTML = `
    ${renderHistoryGroups(recentHistory)}
    ${olderHistory.length ? `
      <details class="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
        <summary class="cursor-pointer text-xs font-semibold text-brand-700">Ver más (${olderHistory.length})</summary>
        <div class="mt-2.5 space-y-2.5">${renderHistoryGroups(olderHistory)}</div>
      </details>
    ` : ''}
  `;
}

function renderWaterHistory() {
  const historyList = document.getElementById('waterHistoryList');
  const history = Array.isArray(appState.waterHistory) ? appState.waterHistory : [];
  const todayKey = getLocalDateKey();
  const dailyEntries = history
    .filter(entry => entry.date === todayKey)
    .sort((a, b) => (Date.parse(b.loggedAt) || 0) - (Date.parse(a.loggedAt) || 0));
  if (!dailyEntries.length) {
    historyList.innerHTML = '<p class="text-xs text-slate-400 text-center py-2">Aún no hay ingestas de agua hoy.</p>';
    return;
  }

  const visibleEntries = dailyEntries.slice(0, 3);
  const olderEntries = dailyEntries.slice(3);
  const renderEntries = entries => entries.map(entry => {
    const amountMl = Number(entry.amountMl) || 0;
    const label = amountMl < 0 ? `Ajuste: ${amountMl} ml` : `${amountMl} ml`;
    return `
      <article class="flex items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-white px-3 py-2 text-[11px]">
        <span class="font-semibold text-slate-500">${formatActivityLoggedTime(entry.loggedAt)}</span>
        <span class="shrink-0 font-bold text-water-700">${label}</span>
      </article>
    `;
  }).join('');

  historyList.innerHTML = `
    <div class="space-y-2.5">
      <div class="space-y-1.5">${renderEntries(visibleEntries)}</div>
      ${olderEntries.length ? `
        <details class="pt-1">
          <summary class="cursor-pointer text-[11px] font-semibold text-water-700">
            Ver más (${olderEntries.length} ${olderEntries.length === 1 ? 'registro' : 'registros'})
          </summary>
          <div class="mt-2 space-y-1.5">${renderEntries(olderEntries)}</div>
        </details>
      ` : ''}
    </div>
  `;
}

function applySexFromData() {
  const sex = appState.healthRecords[0]?.sex;
  if (!sex) return;
  const radio = document.querySelector(`input[name="bioSex"][value="${sex}"]`);
  if (radio) radio.checked = true;
}

function showAppVersion(version) {
  if (!version) return;
  const label = `v${version}`;
  document.getElementById('appVersion').textContent = label;
  document.getElementById('appVersionBadge').textContent = label;
}

function renderRoutineItems(items) {
  return items.split(/[,\r\n]+/).map(item => item.trim()).filter(Boolean)
    .map(item => `<li>${item}</li>`).join('');
}

function renderTodayRoutineCards(routines, completedRoutineIds, dateKey = getLocalDateKey()) {
  const dateIsFuture = isFutureDate(dateKey);
  const dateIsToday = dateKey === getLocalDateKey();
  return routines.map(routine => {
    const isComplete = completedRoutineIds.includes(routine.id);
    const activityEntry = getRoutineActivityEntry(dateKey, routine.id);
    const completionCheckbox = `<label class="inline-flex items-center gap-2 cursor-pointer">
      <input type="checkbox" checked
        onchange="toggleRoutineActivity('${routine.id}', '${dateKey}')"
        aria-label="Desmarcar ${routine.name} como completada"
        class="peer sr-only">
      <span aria-hidden="true"
        class="flex h-5 w-5 items-center justify-center rounded border-2 border-emerald-600 bg-emerald-600 text-xs font-bold text-white transition peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-300">✓</span>
    </label>`;
    const controls = dateIsFuture ? '' : dateIsToday
      ? isComplete
        ? `<div class="flex items-center gap-2 shrink-0">
            ${completionCheckbox}
            <button type="button" onclick="openRoutineTimeModal('${routine.id}', '${dateKey}')"
              class="text-[11px] font-semibold text-brand-700 hover:text-brand-900">Editar horario</button>
          </div>`
        : activityEntry?.startedAt
          ? `<div class="flex flex-col items-end gap-1 shrink-0">
              <span class="text-[10px] font-semibold text-brand-700">Empezada ${formatActivityLoggedTime(activityEntry.startedAt)}</span>
              <button type="button" onclick="finishRoutineActivity('${routine.id}', '${dateKey}')"
                class="px-3 py-2 min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition">Finalizar</button>
            </div>`
          : `<button type="button" onclick="startRoutineActivity('${routine.id}', '${dateKey}')"
              class="px-3 py-2 min-h-[40px] rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold transition shrink-0">Empezar</button>`
      : isComplete
        ? `<div class="flex flex-wrap items-center justify-end gap-2 shrink-0">
            ${completionCheckbox}
            <button type="button" onclick="openRoutineTimeModal('${routine.id}', '${dateKey}')"
              class="text-[11px] font-semibold text-brand-700 hover:text-brand-900">Editar horario</button>
          </div>`
        : `<button type="button" onclick="openRoutineTimeModal('${routine.id}', '${dateKey}')"
            class="px-3 py-2 min-h-[40px] rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold transition shrink-0">Registrar horario</button>`;
    return `
      <article class="rounded-2xl border transition-colors ${isComplete ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200 bg-slate-50/60'} p-3.5 space-y-3">
        <div class="flex items-center justify-between gap-3">
          <h3 class="text-sm font-bold text-slate-900">${routine.name}</h3>
          ${controls}
        </div>
        ${isComplete && activityEntry?.startedAt && activityEntry?.finishedAt
        ? `<p class="text-[11px] font-medium text-emerald-800">Inicio ${formatActivityLoggedTime(activityEntry.startedAt)} · Fin ${formatActivityLoggedTime(activityEntry.finishedAt)}</p>`
        : ''}
        <div class="space-y-2 border-t border-slate-200/70 pt-3">
          <div>
            <span class="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 font-bold text-[10px]">Calentamiento</span>
            <ul class="mt-1.5 list-disc pl-5 space-y-0.5 text-xs leading-relaxed text-slate-700">${renderRoutineItems(routine.warmup)}</ul>
          </div>
          <div>
            <span class="px-2 py-0.5 rounded-md bg-brand-100 text-brand-800 font-bold text-[10px]">Ejercicio</span>
            <ul class="mt-1.5 list-disc pl-5 space-y-0.5 text-xs leading-relaxed font-medium text-slate-800">${renderRoutineItems(routine.main)}</ul>
          </div>
          <div>
            <span class="px-2 py-0.5 rounded-md bg-water-100 text-water-800 font-bold text-[10px]">Enfriamiento</span>
            <ul class="mt-1.5 list-disc pl-5 space-y-0.5 text-xs leading-relaxed text-slate-700">${renderRoutineItems(routine.cooldown)}</ul>
          </div>
        </div>
      </article>`;
  }).join('');
}

// -----------------------------------------------------------
// INICIALIZACIÓN (carga config + datos JSON, luego renderiza)
// -----------------------------------------------------------
async function initApp() {
  try {
    const [config, activityData] = await Promise.all([
      fetchJSON('data/config.json'),
      fetchJSON('data/activity.json')
    ]);
    STORAGE_KEY = config.storageKey || STORAGE_KEY;
    WATER_CAP_ML = config.waterCapMl || WATER_CAP_ML;
    showAppVersion(config.version);
    appState = await loadState(activityData);
    applySexFromData();
    renderAll();
  } catch (err) {
    console.error(err);
    showToast('No se pudieron cargar los datos. Abre la app desde un servidor local (http://), no con file://', 'warn');
  }
}

document.addEventListener('DOMContentLoaded', initApp);
