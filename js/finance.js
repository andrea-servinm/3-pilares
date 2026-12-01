// -----------------------------------------------------------
// FINANZAS: CUENTAS, MOVIMIENTOS Y CIERRES MENSUALES
// -----------------------------------------------------------
const FINANCE_STORAGE_KEY = 'mi_seguimiento_finanzas_v1';
const financeMonthInput = document.getElementById('financeMonth');
const financeYearInput = document.getElementById('financeYear');
const financeToday = getLocalDateKey();
const financeCurrentMonth = financeToday.slice(0, 7);
const financeExpandedLists = new Set();
let financeState = {
  accounts: [],
  cards: [],
  fixedExpenses: [],
  transactions: [],
  closures: []
};

function financeId() {
  return globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `finance-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function financeEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function financeMoney(amount) {
  return `Gs. ${new Intl.NumberFormat('es-PY', { maximumFractionDigits: 0 }).format(amount)}`;
}

function financeMonthLabel(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(year, monthNumber - 1, 1).toLocaleDateString('es-PY', {
    month: 'long',
    year: 'numeric'
  });
}

function financeDateLabel(date) {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

function financeSelectedMonth() {
  return `${financeYearInput.value || financeCurrentMonth.slice(0, 4)}-${financeMonthInput.value || financeCurrentMonth.slice(5, 7)}`;
}

function financeSetMonth(month) {
  const year = month.slice(0, 4);
  if (![...financeYearInput.options].some(option => option.value === year)) {
    financeYearInput.add(new Option(year, year));
  }
  financeYearInput.value = year;
  financeMonthInput.value = month.slice(5, 7);
}

function financePopulateMonthOptions() {
  financeMonthInput.innerHTML = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(2026, index, 1);
    const label = date.toLocaleDateString('es-PY', { month: 'long' });
    return `<option value="${String(index + 1).padStart(2, '0')}">${label}</option>`;
  }).join('');

  const knownMonths = [
    ...financeState.accounts.map(item => item.createdMonth),
    ...financeState.cards.map(item => item.createdMonth),
    ...financeState.fixedExpenses.map(item => item.createdMonth),
    ...financeState.transactions.map(item => item.date.slice(0, 7)),
    ...financeState.closures.map(item => item.month)
  ];
  const thisYear = Number(financeCurrentMonth.slice(0, 4));
  const earliest = knownMonths.length
    ? Math.min(...knownMonths.map(value => Number(value.slice(0, 4))))
    : thisYear - 10;
  const firstYear = Math.min(earliest, thisYear - 10);
  financeYearInput.innerHTML = Array.from(
    { length: thisYear + 5 - firstYear + 1 },
    (_, index) => `<option value="${firstYear + index}">${firstYear + index}</option>`
  ).join('');
}

function financeRenderLimitedList(containerId, listId, items, renderItem, emptyMessage) {
  const container = document.getElementById(containerId);
  if (!items.length) {
    container.innerHTML = `<p class="text-xs text-slate-400">${emptyMessage}</p>`;
    return;
  }
  const expanded = financeExpandedLists.has(listId);
  const visibleItems = expanded ? items : items.slice(0, 3);
  container.innerHTML = `${visibleItems.map(renderItem).join('')}${
    items.length > 3
      ? `<button type="button" data-finance-expand="${listId}" class="w-full py-2 text-xs font-bold text-brand-700">${expanded ? 'Ver menos' : 'Ver más'}</button>`
      : ''
  }`;
}

function financeValidMonth(value) {
  if (!/^\d{4}-\d{2}$/.test(value)) return false;
  const [year, month] = value.split('-').map(Number);
  return month >= 1 && month <= 12 && year >= 1900 && year <= 9999;
}

function financeValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function financePositiveAmount(value, allowZero = false) {
  const amount = Number(value);
  return Number.isSafeInteger(amount) && (allowZero ? amount >= 0 : amount > 0) ? amount : null;
}

function financeNotice(message, type = 'success') {
  if (typeof showToast === 'function') showToast(message, type);
  else window.alert(message);
}

function financeSave() {
  try {
    localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(financeState));
    return true;
  } catch (error) {
    console.error('Error guardando datos financieros:', error);
    financeNotice('No se pudieron guardar los datos financieros en este dispositivo.', 'warn');
    return false;
  }
}

function financeValidateBackup(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const collections = ['accounts', 'cards', 'fixedExpenses', 'transactions', 'closures'];
  if (collections.some(key => !Array.isArray(data[key]))) return false;

  const uniqueIds = new Set();
  for (const account of data.accounts) {
    if (!account || typeof account.id !== 'string' || !account.id ||
      typeof account.name !== 'string' || !account.name.trim() ||
      !['bank', 'cash', 'savings'].includes(account.type) ||
      !Number.isSafeInteger(account.openingBalance) || account.openingBalance < 0 ||
      !financeValidMonth(account.createdMonth) || uniqueIds.has(account.id)) return false;
    uniqueIds.add(account.id);
  }
  for (const card of data.cards) {
    if (!card || typeof card.id !== 'string' || !card.id ||
      typeof card.name !== 'string' || !card.name.trim() ||
      !Number.isSafeInteger(card.limit) || card.limit <= 0 ||
      (card.openingDebt !== undefined &&
        (!Number.isSafeInteger(card.openingDebt) || card.openingDebt < 0 || card.openingDebt > card.limit)) ||
      !financeValidMonth(card.createdMonth) || uniqueIds.has(card.id)) return false;
    uniqueIds.add(card.id);
  }
  for (const fixed of data.fixedExpenses) {
    if (!fixed || typeof fixed.id !== 'string' || !fixed.id ||
      typeof fixed.name !== 'string' || !fixed.name.trim() ||
      !Number.isSafeInteger(fixed.amount) || fixed.amount <= 0 ||
      !financeValidMonth(fixed.createdMonth) || uniqueIds.has(fixed.id)) return false;
    uniqueIds.add(fixed.id);
  }
  for (const transaction of data.transactions) {
    if (!transaction || typeof transaction.id !== 'string' || !transaction.id ||
      !['income', 'expense', 'fixedPayment', 'transfer', 'cardPayment'].includes(transaction.type) ||
      !Number.isSafeInteger(transaction.amount) || transaction.amount <= 0 ||
      !financeValidDate(transaction.date) || uniqueIds.has(transaction.id)) return false;
    uniqueIds.add(transaction.id);
    if (transaction.type === 'expense') {
      if (transaction.cardId) {
        if (transaction.accountId || !data.cards.some(item =>
          item.id === transaction.cardId && item.createdMonth <= transaction.date.slice(0, 7))) return false;
      } else if (!data.accounts.some(item =>
        item.id === transaction.accountId && item.createdMonth <= transaction.date.slice(0, 7))) return false;
    }
    if (transaction.type === 'income' &&
      !data.accounts.some(item => item.id === transaction.accountId && item.createdMonth <= transaction.date.slice(0, 7))) return false;
    if (transaction.type === 'fixedPayment') {
      const fixed = data.fixedExpenses.find(item => item.id === transaction.fixedExpenseId);
      if (!fixed || !financeValidMonth(transaction.fixedMonth) ||
        !transaction.date.startsWith(transaction.fixedMonth) ||
        fixed.createdMonth > transaction.fixedMonth || transaction.amount !== fixed.amount ||
        !data.accounts.some(item => item.id === transaction.accountId &&
          item.type !== 'savings' && item.createdMonth <= transaction.date.slice(0, 7)) ||
        data.transactions.some(other => other !== transaction &&
          other.type === 'fixedPayment' && other.fixedExpenseId === transaction.fixedExpenseId &&
          other.fixedMonth === transaction.fixedMonth)) return false;
    }
    if (transaction.type === 'cardPayment' &&
      (!data.accounts.some(item => item.id === transaction.accountId && item.createdMonth <= transaction.date.slice(0, 7)) ||
        !data.cards.some(item => item.id === transaction.cardId && item.createdMonth <= transaction.date.slice(0, 7)))) return false;
    if (transaction.type === 'transfer' &&
      (transaction.fromAccountId === transaction.toAccountId ||
        !data.accounts.some(item => item.id === transaction.fromAccountId && item.createdMonth <= transaction.date.slice(0, 7)) ||
        !data.accounts.some(item => item.id === transaction.toAccountId && item.createdMonth <= transaction.date.slice(0, 7)))) return false;
  }
  for (const closure of data.closures) {
    if (!closure || !financeValidMonth(closure.month) ||
      !closure.snapshot || typeof closure.snapshot !== 'object' ||
      typeof closure.closedAt !== 'string' || Number.isNaN(Date.parse(closure.closedAt)) ||
      !Number.isSafeInteger(closure.snapshot.accountTotal) ||
      !Number.isSafeInteger(closure.snapshot.savingsTotal) ||
      !Number.isSafeInteger(closure.snapshot.incomeTotal) ||
      !Number.isSafeInteger(closure.snapshot.expenseTotal) ||
      !Number.isSafeInteger(closure.snapshot.netTotal) ||
      data.closures.filter(item => item?.month === closure.month).length !== 1) return false;
  }
  return true;
}

function financeLoad() {
  try {
    const raw = localStorage.getItem(FINANCE_STORAGE_KEY);
    if (!raw) return true;
    const stored = JSON.parse(raw);
    if (!financeValidateBackup(stored)) {
      financeNotice('Los datos financieros guardados no son válidos. Importa un respaldo válido para restaurarlos.', 'warn');
      return false;
    }
    financeState = {
      accounts: stored.accounts,
      cards: stored.cards.map(card => ({
        ...card,
        openingDebt: card.openingDebt ?? 0
      })),
      fixedExpenses: stored.fixedExpenses,
      transactions: stored.transactions,
      closures: stored.closures
    };
    return true;
  } catch (error) {
    console.error('Error leyendo datos financieros:', error);
    financeNotice('No se pudieron leer los datos financieros guardados.', 'warn');
    return false;
  }
}

function financeIsClosed(month) {
  return financeState.closures.some(closure => closure.month === month);
}

function financeEnsureOpen(month) {
  if (!financeIsClosed(month)) return true;
  financeNotice(`El mes de ${financeMonthLabel(month)} ya está cerrado y no se puede modificar.`, 'warn');
  return false;
}

function financeMonthEnd(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  return `${year}-${String(monthNumber).padStart(2, '0')}-${String(new Date(year, monthNumber, 0).getDate()).padStart(2, '0')}`;
}

function financeCutoff(month) {
  return month === financeCurrentMonth ? financeToday : financeMonthEnd(month);
}

function financeFindAccount(id) {
  return financeState.accounts.find(account => account.id === id);
}

function financeFindCard(id) {
  return financeState.cards.find(card => card.id === id);
}

function financeAccountBalance(accountId, throughDate) {
  const account = financeFindAccount(accountId);
  if (!account || account.createdMonth > throughDate.slice(0, 7)) return 0;
  return financeState.transactions.reduce((balance, transaction) => {
    if (transaction.date > throughDate) return balance;
    if (transaction.type === 'income' && transaction.accountId === accountId) return balance + transaction.amount;
    if (['expense', 'fixedPayment', 'cardPayment'].includes(transaction.type) &&
      transaction.accountId === accountId) return balance - transaction.amount;
    if (transaction.type === 'transfer') {
      if (transaction.fromAccountId === accountId) return balance - transaction.amount;
      if (transaction.toAccountId === accountId) return balance + transaction.amount;
    }
    return balance;
  }, account.openingBalance);
}

function financeAccountMinimumBalance(accountId, openingBalance) {
  const transactions = financeState.transactions
    .map((transaction, index) => ({ transaction, index }))
    .filter(({ transaction }) =>
      transaction.accountId === accountId ||
      transaction.fromAccountId === accountId ||
      transaction.toAccountId === accountId
    )
    .sort((left, right) =>
      left.transaction.date.localeCompare(right.transaction.date) || left.index - right.index
    );
  let minimum = openingBalance;
  let balance = openingBalance;
  transactions.forEach(({ transaction }) => {
    if (transaction.type === 'income') balance += transaction.amount;
    if (['expense', 'fixedPayment', 'cardPayment'].includes(transaction.type)) balance -= transaction.amount;
    if (transaction.type === 'transfer') {
      if (transaction.fromAccountId === accountId) balance -= transaction.amount;
      if (transaction.toAccountId === accountId) balance += transaction.amount;
    }
    minimum = Math.min(minimum, balance);
  });
  return minimum;
}

function financeAccountHasHistory(accountId) {
  return financeState.transactions.some(transaction =>
    transaction.accountId === accountId ||
    transaction.fromAccountId === accountId ||
    transaction.toAccountId === accountId
  );
}

function financeCardDebt(cardId, throughDate) {
  const card = financeFindCard(cardId);
  if (!card || card.createdMonth > throughDate.slice(0, 7)) return 0;
  return financeState.transactions.reduce((debt, transaction) => {
    if (transaction.date > throughDate) return debt;
    if (transaction.type === 'expense' && transaction.cardId === cardId) return debt + transaction.amount;
    if (transaction.type === 'cardPayment' && transaction.cardId === cardId) return debt - transaction.amount;
    return debt;
  }, card.openingDebt ?? 0);
}

function financeCardDebtRange(cardId, openingDebt) {
  const transactions = financeState.transactions
    .map((transaction, index) => ({ transaction, index }))
    .filter(({ transaction }) =>
      (transaction.type === 'expense' || transaction.type === 'cardPayment') &&
      transaction.cardId === cardId
    )
    .sort((left, right) =>
      left.transaction.date.localeCompare(right.transaction.date) || left.index - right.index
    );
  let minimum = openingDebt;
  let maximum = openingDebt;
  let debt = openingDebt;
  transactions.forEach(({ transaction }) => {
    debt += transaction.type === 'expense' ? transaction.amount : -transaction.amount;
    minimum = Math.min(minimum, debt);
    maximum = Math.max(maximum, debt);
  });
  return { minimum, maximum };
}

function financeHasClosedHistory(createdMonth) {
  return financeState.closures.some(closure => closure.month >= createdMonth);
}

function financeCardHasHistory(cardId) {
  return financeState.transactions.some(transaction => transaction.cardId === cardId);
}

function financeSummary(month) {
  const cutoff = financeCutoff(month);
  const monthTransactions = financeState.transactions.filter(transaction =>
    transaction.date.startsWith(month)
  );
  const accountTotal = financeState.accounts
    .filter(account => account.type === 'bank' || account.type === 'cash')
    .reduce((sum, account) => sum + financeAccountBalance(account.id, cutoff), 0);
  const savingsTotal = financeState.accounts
    .filter(account => account.type === 'savings')
    .reduce((sum, account) => sum + financeAccountBalance(account.id, cutoff), 0);
  const incomeTotal = monthTransactions
    .filter(transaction => transaction.type === 'income')
    .reduce((sum, transaction) => sum + transaction.amount, 0);
  const variableExpenses = monthTransactions
    .filter(transaction => transaction.type === 'expense')
    .reduce((sum, transaction) => sum + transaction.amount, 0);
  const fixedExpenses = financeState.fixedExpenses
    .filter(expense => expense.createdMonth <= month)
    .reduce((sum, expense) => sum + expense.amount, 0);
  const expenseTotal = variableExpenses + fixedExpenses;
  return {
    accountTotal,
    savingsTotal,
    incomeTotal,
    expenseTotal,
    netTotal: accountTotal - expenseTotal
  };
}

function financeRenderOverview(month, summary) {
  const savingsAccountIds = new Set(
    financeState.accounts
      .filter(account => account.type === 'savings' && account.createdMonth <= month)
      .map(account => account.id)
  );
  const savingsThisMonth = financeState.transactions
    .filter(transaction => transaction.date.startsWith(month))
    .reduce((total, transaction) => {
      if (transaction.type === 'income' && savingsAccountIds.has(transaction.accountId)) {
        return total + transaction.amount;
      }
      if (['expense', 'fixedPayment', 'cardPayment'].includes(transaction.type) &&
        savingsAccountIds.has(transaction.accountId)) {
        return total - transaction.amount;
      }
      if (transaction.type === 'transfer') {
        if (savingsAccountIds.has(transaction.fromAccountId)) total -= transaction.amount;
        if (savingsAccountIds.has(transaction.toAccountId)) total += transaction.amount;
      }
      return total;
    }, 0);
  const savingsTarget = Math.round(summary.incomeTotal * 0.2);
  const savingsProgress = savingsTarget > 0
    ? Math.max(0, Math.round((savingsThisMonth / savingsTarget) * 100))
    : 0;
  const progressBarValue = Math.min(100, savingsProgress);
  const fixedExpenses = financeState.fixedExpenses.filter(expense => expense.createdMonth <= month);
  const paidFixedIds = new Set(
    financeState.transactions
      .filter(transaction => transaction.type === 'fixedPayment' && transaction.fixedMonth === month)
      .map(transaction => transaction.fixedExpenseId)
  );
  const pendingFixedCount = fixedExpenses.filter(expense => !paidFixedIds.has(expense.id)).length;

  document.getElementById('financeOverviewMonth').textContent = financeMonthLabel(month);
  document.getElementById('financeOverviewAccountBalance').textContent = financeMoney(summary.accountTotal);
  document.getElementById('financeOverviewSavingsAmount').textContent = financeMoney(savingsThisMonth);
  document.getElementById('financeOverviewSavingsTarget').textContent =
    `Meta 20% de ingresos: ${financeMoney(savingsTarget)}`;
  document.getElementById('financeOverviewSavingsProgress').textContent = `${savingsProgress}%`;
  document.getElementById('financeOverviewSavingsBar').style.width = `${progressBarValue}%`;
  document.querySelector('[aria-label="Progreso de la meta de ahorro"]').setAttribute('aria-valuenow', progressBarValue);
  document.getElementById('financeOverviewFixedCount').textContent =
    `${pendingFixedCount}/${fixedExpenses.length}`;
}

function financeAccountOptions(filter = () => true) {
  const accounts = financeState.accounts.filter(filter);
  return `<option value="">Elegir cuenta</option>${accounts.map(account =>
    `<option value="${financeEscape(account.id)}">${financeEscape(account.name)} · ${financeMoney(financeAccountBalance(account.id, financeCutoff(financeSelectedMonth())))}</option>`
  ).join('')}`;
}

function financeCardOptions() {
  return `<option value="">Elegir tarjeta</option>${financeState.cards.map(card =>
    `<option value="${financeEscape(card.id)}">${financeEscape(card.name)} · disponible ${financeMoney(card.limit - financeCardDebt(card.id, financeCutoff(financeSelectedMonth())))}</option>`
  ).join('')}`;
}

function financeSetSelect(select, options) {
  const selected = select.value;
  select.innerHTML = options;
  if ([...select.options].some(option => option.value === selected)) select.value = selected;
}

function financeRenderAccounts() {
  const month = financeSelectedMonth();
  const cutoff = financeCutoff(month);
  const typeNames = { bank: 'Banco', cash: 'Efectivo', savings: 'Ahorro' };
  financeRenderLimitedList('financeAccountsList', 'accounts', [...financeState.accounts].reverse(), account => `
      <div class="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2.5">
        <div class="flex items-center justify-between gap-3">
          <div class="min-w-0"><p class="truncate text-xs font-bold text-slate-800">${financeEscape(account.name)}</p>
          <p class="text-[10px] text-slate-500">${typeNames[account.type]}</p></div>
          <strong class="shrink-0 text-xs ${account.type === 'savings' ? 'text-sky-700' : 'text-slate-800'}">${financeMoney(financeAccountBalance(account.id, cutoff))}</strong>
        </div>
        <div class="mt-2 flex justify-end gap-3">
          <button type="button" data-edit-account="${financeEscape(account.id)}" class="text-[10px] font-bold text-brand-700">Editar</button>
          <button type="button" data-delete-account="${financeEscape(account.id)}" class="text-[10px] font-bold text-rose-700">Eliminar</button>
        </div>
      </div>`,
  'Todavía no hay cuentas registradas.');
}

function financeRenderCards() {
  const cutoff = financeCutoff(financeSelectedMonth());
  financeRenderLimitedList('financeCardsList', 'cards', [...financeState.cards].reverse(), card => {
      const debt = financeCardDebt(card.id, cutoff);
      return `<div class="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2.5">
        <div class="flex items-center justify-between gap-2"><p class="truncate text-xs font-bold text-slate-800">${financeEscape(card.name)}</p>
        <span class="text-[10px] font-semibold text-slate-500">Límite ${financeMoney(card.limit)}</span></div>
        <div class="mt-1 flex justify-between text-[10px]"><span class="text-rose-700">Utilizado ${financeMoney(debt)}</span>
        <span class="font-bold text-emerald-700">Disponible ${financeMoney(card.limit - debt)}</span></div>
        <div class="mt-2 flex justify-end gap-3">
          <button type="button" data-edit-card="${financeEscape(card.id)}" class="text-[10px] font-bold text-brand-700">Editar</button>
          <button type="button" data-delete-card="${financeEscape(card.id)}" class="text-[10px] font-bold text-rose-700">Eliminar</button>
        </div>
      </div>`;
    },
    'Todavía no hay tarjetas registradas.');
}

function financeRenderFixed() {
  const month = financeSelectedMonth();
  const availableFixed = financeState.fixedExpenses
    .filter(expense => expense.createdMonth <= month)
    .reverse();
  const isClosed = financeIsClosed(month);
  financeRenderLimitedList('financeFixedList', 'fixed', availableFixed, expense => {
      const payment = financeState.transactions.find(transaction =>
        transaction.type === 'fixedPayment' &&
        transaction.fixedExpenseId === expense.id &&
        transaction.fixedMonth === month
      );
      return `<div class="rounded-xl border ${payment ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-slate-50/60'} p-3">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0"><p class="truncate text-xs font-bold text-slate-800">${financeEscape(expense.name)}</p>
          <p class="text-[10px] text-slate-500">${financeMoney(expense.amount)} · ${payment ? `Pagado el ${financeDateLabel(payment.date)}` : 'Pendiente'}</p></div>
          ${payment ? '<span class="shrink-0 rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-bold text-emerald-800">Pagado</span>' : '<span class="shrink-0 rounded-full bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-800">Pendiente</span>'}
        </div>
        ${!payment && !isClosed ? `<button type="button" data-pay-fixed="${financeEscape(expense.id)}" class="mt-2 w-full py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold">Pagar ${financeMoney(expense.amount)}</button>` : ''}
      </div>`;
    },
    'No hay gastos fijos para este mes. Los gastos nuevos comenzarán en el mes seleccionado.');
}

function financeTransactionDescription(transaction) {
  if (transaction.type === 'income') return transaction.description || 'Ingreso';
  if (transaction.type === 'expense') return transaction.description || 'Gasto variable';
  if (transaction.type === 'fixedPayment') {
    const expense = financeState.fixedExpenses.find(item => item.id === transaction.fixedExpenseId);
    return expense?.name || 'Pago de gasto fijo';
  }
  if (transaction.type === 'cardPayment') {
    const card = financeFindCard(transaction.cardId);
    return `Pago de tarjeta${card ? ` · ${card.name}` : ''}`;
  }
  const from = financeFindAccount(transaction.fromAccountId)?.name || 'Cuenta';
  const to = financeFindAccount(transaction.toAccountId)?.name || 'Cuenta';
  return `Transferencia · ${from} a ${to}`;
}

function financeRenderTransactions() {
  const transactions = financeState.transactions
    .filter(transaction => transaction.date.startsWith(financeSelectedMonth()))
    .sort((left, right) => right.date.localeCompare(left.date) || right.id.localeCompare(left.id));
  const signClasses = { income: 'text-emerald-700', expense: 'text-rose-700', fixedPayment: 'text-amber-700', cardPayment: 'text-slate-700', transfer: 'text-slate-600' };
  const prefix = { income: '+', expense: '−', fixedPayment: '−', cardPayment: '−', transfer: '' };
  financeRenderLimitedList('financeTransactionsList', 'transactions', transactions, transaction => `<div class="flex items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-100 px-3 py-2.5">
      <div class="min-w-0"><p class="truncate text-xs font-semibold text-slate-800">${financeEscape(financeTransactionDescription(transaction))}</p>
      <p class="text-[10px] text-slate-500">${financeDateLabel(transaction.date)}${transaction.type === 'expense' && transaction.cardId ? ' · Tarjeta de crédito' : ''}</p></div>
      <strong class="shrink-0 text-xs ${signClasses[transaction.type]}">${prefix[transaction.type]}${financeMoney(transaction.amount)}</strong>
    </div>`,
  'No hay movimientos registrados en este mes.');
}

function financeRenderClosures() {
  const selectedMonth = financeSelectedMonth();
  const closure = financeState.closures.find(item => item.month === selectedMonth);
  document.getElementById('financeClosureStatus').textContent = closure
    ? `Mes cerrado el ${new Date(closure.closedAt).toLocaleDateString('es-PY')}. Los registros históricos se conservan.`
    : 'Los saldos se trasladan al mes siguiente y los gastos fijos quedan pendientes.';
  document.querySelector('[data-open-finance-modal="financeCloseModal"]').classList.toggle('hidden', Boolean(closure));
  financeRenderLimitedList('financeClosuresList', 'closures',
    [...financeState.closures].sort((a, b) => b.month.localeCompare(a.month)), item =>
      `<div class="flex items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-100 px-3 py-2">
        <span class="text-xs font-semibold capitalize text-slate-700">${financeEscape(financeMonthLabel(item.month))}</span>
        <span class="text-right text-[10px] text-slate-500">Cuentas ${financeMoney(item.snapshot.accountTotal)} · Gastos ${financeMoney(item.snapshot.expenseTotal)}</span>
      </div>`,
    'Todavía no hay meses cerrados.');
}

function financeRender() {
  const month = financeSelectedMonth();
  const summary = financeSummary(month);
  financeRenderOverview(month, summary);
  document.getElementById('financeAccountTotal').textContent = financeMoney(summary.accountTotal);
  document.getElementById('financeSavingsTotal').textContent = financeMoney(summary.savingsTotal);
  document.getElementById('financeIncomeTotal').textContent = financeMoney(summary.incomeTotal);
  document.getElementById('financeExpenseTotal').textContent = financeMoney(summary.expenseTotal);
  document.getElementById('financeNetTotal').textContent = financeMoney(summary.netTotal);
  financeRenderAccounts();
  financeRenderCards();
  financeRenderFixed();
  financeRenderTransactions();
  financeRenderClosures();

  const accountOptions = financeAccountOptions();
  const spendOptions = financeAccountOptions(account => account.type !== 'savings');
  const savingsOptions = financeAccountOptions(account => account.type === 'savings');
  const cardOptions = financeCardOptions();
  document.querySelectorAll('#financeMovementForm select[name="accountId"], #financeTransferForm select[name="fromAccountId"], #financeTransferForm select[name="toAccountId"], #financeFixedPayForm select[name="accountId"]').forEach(select =>
    financeSetSelect(select, accountOptions)
  );
  financeSetSelect(document.querySelector('#financeCloseForm select[name="fromAccountId"]'), spendOptions);
  financeSetSelect(document.querySelector('#financeCloseForm select[name="toAccountId"]'), savingsOptions);
  document.querySelectorAll('#financeMovementForm select[name="cardId"]').forEach(select =>
    financeSetSelect(select, cardOptions)
  );
  financeSetSelect(document.querySelector('#financeFixedPayForm select[name="accountId"]'), spendOptions);
  financeUpdateMovementFields();
}

function financeRecord(transaction) {
  financeState.transactions.push({ id: financeId(), ...transaction });
  if (!financeSave()) {
    financeState.transactions.pop();
    return false;
  }
  financeRender();
  return true;
}

function financeGetRequired(form, name) {
  return form.elements.namedItem(name)?.value?.trim() || '';
}

function financeBindForm(id, handler) {
  document.getElementById(id).addEventListener('submit', event => {
    event.preventDefault();
    if (handler(event.currentTarget) === true) {
      event.currentTarget.closest('dialog')?.close();
    }
  });
}

function financePrepareAccountForm(account) {
  const form = document.getElementById('financeAccountForm');
  const hasClosedHistory = account && financeHasClosedHistory(account.createdMonth);
  form.reset();
  form.elements.namedItem('accountId').value = account?.id ?? '';
  if (account) {
    form.elements.namedItem('name').value = account.name;
    form.elements.namedItem('type').value = account.type;
    form.elements.namedItem('balance').value = account.openingBalance;
  }
  form.elements.namedItem('type').disabled = Boolean(hasClosedHistory);
  form.elements.namedItem('balance').disabled = Boolean(hasClosedHistory);
  document.getElementById('financeAccountModalTitle').textContent = account ? 'Editar cuenta' : 'Agregar cuenta';
  document.getElementById('financeAccountSubmit').textContent = account ? 'Guardar cambios' : 'Agregar cuenta';
  document.getElementById('financeAccountEditNotice').classList.toggle('hidden', !hasClosedHistory);
}

function financePrepareCardForm(card) {
  const form = document.getElementById('financeCardForm');
  const hasClosedHistory = card && financeHasClosedHistory(card.createdMonth);
  form.reset();
  form.elements.namedItem('cardId').value = card?.id ?? '';
  if (card) {
    form.elements.namedItem('name').value = card.name;
    form.elements.namedItem('limit').value = card.limit;
    form.elements.namedItem('openingDebt').value = card.openingDebt ?? 0;
  }
  form.elements.namedItem('limit').disabled = Boolean(hasClosedHistory);
  form.elements.namedItem('openingDebt').disabled = Boolean(hasClosedHistory);
  document.getElementById('financeCardModalTitle').textContent = card ? 'Editar tarjeta' : 'Agregar tarjeta';
  document.getElementById('financeCardSubmit').textContent = card ? 'Guardar cambios' : 'Agregar tarjeta';
  document.getElementById('financeCardEditNotice').classList.toggle('hidden', !hasClosedHistory);
}

function financeDeleteAccount(account) {
  if (financeHasClosedHistory(account.createdMonth)) {
    financeNotice('No se puede eliminar una cuenta que forma parte de meses cerrados.', 'warn');
    return;
  }
  if (financeAccountHasHistory(account.id)) {
    financeNotice('No se puede eliminar una cuenta con movimientos asociados.', 'warn');
    return;
  }
  if (account.openingBalance !== 0) {
    financeNotice('No se puede eliminar una cuenta con saldo distinto de cero. Transfiere el saldo o edítalo a cero.', 'warn');
    return;
  }
  if (!window.confirm(`¿Eliminar la cuenta "${account.name}"?`)) return;
  const index = financeState.accounts.indexOf(account);
  financeState.accounts.splice(index, 1);
  if (!financeSave()) {
    financeState.accounts.splice(index, 0, account);
    return;
  }
  financeRender();
  financeNotice('Cuenta eliminada.');
}

function financeDeleteCard(card) {
  if (financeHasClosedHistory(card.createdMonth)) {
    financeNotice('No se puede eliminar una tarjeta que forma parte de meses cerrados.', 'warn');
    return;
  }
  if (financeCardHasHistory(card.id)) {
    financeNotice('No se puede eliminar una tarjeta con movimientos asociados.', 'warn');
    return;
  }
  if ((card.openingDebt ?? 0) !== 0) {
    financeNotice('No se puede eliminar una tarjeta con deuda. Edita la deuda a cero antes de eliminarla.', 'warn');
    return;
  }
  if (!window.confirm(`¿Eliminar la tarjeta "${card.name}"?`)) return;
  const index = financeState.cards.indexOf(card);
  financeState.cards.splice(index, 1);
  if (!financeSave()) {
    financeState.cards.splice(index, 0, card);
    return;
  }
  financeRender();
  financeNotice('Tarjeta eliminada.');
}

function financeHandleMonthChange() {
  if (!financeValidMonth(financeSelectedMonth())) {
    financeSetMonth(financeCurrentMonth);
    financeNotice('Selecciona un mes válido.', 'warn');
    return;
  }
  financeRender();
}

financeMonthInput.addEventListener('change', financeHandleMonthChange);
financeYearInput.addEventListener('change', financeHandleMonthChange);

document.addEventListener('click', event => {
  const editAccountButton = event.target.closest('[data-edit-account]');
  if (editAccountButton) {
    const account = financeFindAccount(editAccountButton.dataset.editAccount);
    if (!account) return;
    financePrepareAccountForm(account);
    document.getElementById('financeAccountModal').showModal();
    return;
  }
  const deleteAccountButton = event.target.closest('[data-delete-account]');
  if (deleteAccountButton) {
    const account = financeFindAccount(deleteAccountButton.dataset.deleteAccount);
    if (account) financeDeleteAccount(account);
    return;
  }
  const editCardButton = event.target.closest('[data-edit-card]');
  if (editCardButton) {
    const card = financeFindCard(editCardButton.dataset.editCard);
    if (!card) return;
    financePrepareCardForm(card);
    document.getElementById('financeCardModal').showModal();
    return;
  }
  const deleteCardButton = event.target.closest('[data-delete-card]');
  if (deleteCardButton) {
    const card = financeFindCard(deleteCardButton.dataset.deleteCard);
    if (card) financeDeleteCard(card);
    return;
  }
  const openButton = event.target.closest('[data-open-finance-modal]');
  if (openButton) {
    const modal = document.getElementById(openButton.dataset.openFinanceModal);
    if (modal?.id === 'financeAccountModal') financePrepareAccountForm();
    if (modal?.id === 'financeCardModal') financePrepareCardForm();
    if (modal && !modal.open) modal.showModal();
  }
  const closeButton = event.target.closest('[data-close-finance-modal]');
  if (closeButton) closeButton.closest('dialog')?.close();
  const expandButton = event.target.closest('[data-finance-expand]');
  if (expandButton) {
    const listId = expandButton.dataset.financeExpand;
    if (financeExpandedLists.has(listId)) financeExpandedLists.delete(listId);
    else financeExpandedLists.add(listId);
    financeRender();
  }
});

document.querySelectorAll('dialog[id^="finance"]').forEach(modal => {
  modal.addEventListener('click', event => {
    if (event.target === modal) modal.close();
  });
});

financeBindForm('financeAccountForm', form => {
  const accountId = financeGetRequired(form, 'accountId');
  const name = financeGetRequired(form, 'name');
  const type = financeGetRequired(form, 'type');
  const openingBalance = financePositiveAmount(financeGetRequired(form, 'balance'), true);
  const month = financeSelectedMonth();
  if (!name || !['bank', 'cash', 'savings'].includes(type) || openingBalance === null) {
    financeNotice('Revisa el nombre, tipo y saldo inicial de la cuenta.', 'warn');
    return;
  }
  if (accountId) {
    const account = financeFindAccount(accountId);
    if (!account) {
      financeNotice('No se encontró la cuenta que quieres editar.', 'warn');
      return;
    }
    if (financeHasClosedHistory(account.createdMonth) &&
      (type !== account.type || openingBalance !== account.openingBalance)) {
      financeNotice('No se puede cambiar el tipo o saldo inicial de una cuenta que forma parte de meses cerrados.', 'warn');
      return;
    }
    if (financeAccountMinimumBalance(account.id, openingBalance) < 0) {
      financeNotice('El saldo inicial no puede dejar la cuenta con saldo negativo en sus movimientos.', 'warn');
      return;
    }
    const index = financeState.accounts.indexOf(account);
    financeState.accounts[index] = { ...account, name, type, openingBalance };
    if (!financeSave()) {
      financeState.accounts[index] = account;
      return false;
    }
    form.reset();
    financeRender();
    financeNotice('Cuenta actualizada.');
    return true;
  }
  if (!financeEnsureOpen(month)) return;
  financeState.accounts.push({ id: financeId(), name, type, openingBalance, createdMonth: month });
  if (!financeSave()) {
    financeState.accounts.pop();
    return false;
  }
  form.reset();
  financeRender();
  financeNotice('Cuenta agregada.');
  return true;
});

financeBindForm('financeCardForm', form => {
  const cardId = financeGetRequired(form, 'cardId');
  const name = financeGetRequired(form, 'name');
  const limit = financePositiveAmount(financeGetRequired(form, 'limit'));
  const openingDebt = financePositiveAmount(financeGetRequired(form, 'openingDebt'), true);
  const month = financeSelectedMonth();
  if (!name || limit === null || openingDebt === null || openingDebt > limit) {
    financeNotice('Revisa el nombre, el límite y la deuda inicial. La deuda no puede superar el límite.', 'warn');
    return;
  }
  if (cardId) {
    const card = financeFindCard(cardId);
    if (!card) {
      financeNotice('No se encontró la tarjeta que quieres editar.', 'warn');
      return;
    }
    if (financeHasClosedHistory(card.createdMonth) &&
      (limit !== card.limit || openingDebt !== (card.openingDebt ?? 0))) {
      financeNotice('No se puede cambiar el límite o la deuda inicial de una tarjeta que forma parte de meses cerrados.', 'warn');
      return;
    }
    const debtRange = financeCardDebtRange(card.id, openingDebt);
    if (debtRange.minimum < 0 || debtRange.maximum > limit) {
      financeNotice('El límite y la deuda inicial deben mantener la deuda de la tarjeta entre cero y el límite.', 'warn');
      return;
    }
    const index = financeState.cards.indexOf(card);
    financeState.cards[index] = { ...card, name, limit, openingDebt };
    if (!financeSave()) {
      financeState.cards[index] = card;
      return false;
    }
    form.reset();
    financeRender();
    financeNotice('Tarjeta actualizada.');
    return true;
  }
  if (!financeEnsureOpen(month)) return;
  financeState.cards.push({ id: financeId(), name, limit, openingDebt, createdMonth: month });
  if (!financeSave()) {
    financeState.cards.pop();
    return false;
  }
  form.reset();
  financeRender();
  financeNotice('Tarjeta agregada.');
  return true;
});

financeBindForm('financeFixedForm', form => {
  const name = financeGetRequired(form, 'name');
  const amount = financePositiveAmount(financeGetRequired(form, 'amount'));
  const month = financeSelectedMonth();
  if (!financeEnsureOpen(month)) return;
  if (!name || amount === null) {
    financeNotice('Revisa el nombre y el monto mensual.', 'warn');
    return;
  }
  financeState.fixedExpenses.push({ id: financeId(), name, amount, createdMonth: month });
  if (!financeSave()) {
    financeState.fixedExpenses.pop();
    return false;
  }
  form.reset();
  financeRender();
  financeNotice('Gasto fijo agregado como pendiente.');
  return true;
});

financeBindForm('financeMovementForm', form => {
  const type = financeGetRequired(form, 'type');
  const amount = financePositiveAmount(financeGetRequired(form, 'amount'));
  const date = financeGetRequired(form, 'date');
  const description = financeGetRequired(form, 'description');
  const month = date.slice(0, 7);
  if (!financeValidDate(date)) {
    financeNotice('Selecciona una fecha válida para el movimiento.', 'warn');
    return;
  }
  if (!financeEnsureOpen(month)) return;
  if (!amount || !['income', 'expense', 'cardPayment'].includes(type) ||
    (type !== 'cardPayment' && !description)) {
    financeNotice('Revisa el tipo, monto y descripción del movimiento.', 'warn');
    return;
  }
  let saved = false;
  if (type === 'income') {
    const account = financeFindAccount(financeGetRequired(form, 'accountId'));
    if (!account || account.createdMonth > month) {
      financeNotice('Elige una cuenta creada para esa fecha.', 'warn');
      return;
    }
    saved = financeRecord({ type, amount, date, description, accountId: account.id });
  } else if (type === 'expense') {
    const method = financeGetRequired(form, 'method');
    if (method === 'card') {
      const card = financeFindCard(financeGetRequired(form, 'cardId'));
      if (!card || card.createdMonth > month) {
        financeNotice('Elige una tarjeta creada para esa fecha.', 'warn');
        return;
      }
      if (financeCardDebt(card.id, date) + amount > card.limit) {
        financeNotice('La compra supera el crédito disponible de la tarjeta.', 'warn');
        return;
      }
      saved = financeRecord({ type, amount, date, description, cardId: card.id });
    } else {
      const account = financeFindAccount(financeGetRequired(form, 'accountId'));
      if (!account || account.createdMonth > month) {
        financeNotice('Elige una cuenta creada para esa fecha.', 'warn');
        return;
      }
      if (financeAccountBalance(account.id, date) - amount < 0) {
        financeNotice('La cuenta no tiene saldo suficiente para este gasto.', 'warn');
        return;
      }
      saved = financeRecord({ type, amount, date, description, accountId: account.id });
    }
  } else {
    const card = financeFindCard(financeGetRequired(form, 'cardId'));
    const account = financeFindAccount(financeGetRequired(form, 'accountId'));
    if (!card || !account || card.createdMonth > month || account.createdMonth > month) {
      financeNotice('Elige la tarjeta y la cuenta de origen del pago.', 'warn');
      return;
    }
    if (amount > financeCardDebt(card.id, date)) {
      financeNotice('El pago no puede superar la deuda actual de la tarjeta.', 'warn');
      return;
    }
    if (financeAccountBalance(account.id, date) < amount) {
      financeNotice('La cuenta de origen no tiene saldo suficiente.', 'warn');
      return;
    }
    saved = financeRecord({ type: 'cardPayment', amount, date, cardId: card.id, accountId: account.id });
  }
  if (!saved) return false;
  form.reset();
  form.elements.namedItem('date').value = financeToday;
  financeUpdateMovementFields();
  financeNotice(type === 'cardPayment' ? 'Pago de tarjeta registrado.' : 'Movimiento registrado.');
  return true;
});

function financeUpdateMovementFields() {
  const form = document.getElementById('financeMovementForm');
  const type = form.elements.namedItem('type').value;
  const isExpense = type === 'expense';
  const isCardPayment = type === 'cardPayment';
  const isCard = form.elements.namedItem('method').value === 'card';
  const usesCard = isCardPayment || (isExpense && isCard);
  const needsAccount = type === 'income' || isCardPayment || (isExpense && !isCard);
  const descriptionInput = form.elements.namedItem('description');
  document.getElementById('financeMovementModalTitle').textContent =
    isCardPayment ? 'Pagar tarjeta' : type === 'income' ? 'Registrar ingreso' : 'Registrar gasto variable';
  document.getElementById('financeMovementSubmit').textContent =
    isCardPayment ? 'Registrar pago' : 'Guardar movimiento';
  document.getElementById('financeMovementAccountLabel').textContent =
    isCardPayment ? 'Cuenta de origen' : 'Cuenta';
  document.getElementById('financeMovementDescriptionWrap').classList.toggle('hidden', isCardPayment);
  descriptionInput.required = !isCardPayment;
  document.getElementById('financePaymentMethodWrap').classList.toggle('hidden', !isExpense);
  document.getElementById('financeMovementCardWrap').classList.toggle('hidden', !usesCard);
  document.getElementById('financeMovementAccountWrap').classList.toggle('hidden', !needsAccount);
  form.elements.namedItem('accountId').required = needsAccount;
  form.elements.namedItem('cardId').required = usesCard;
  if (!isExpense) form.elements.namedItem('method').value = 'account';
}

document.querySelector('#financeMovementForm select[name="type"]').addEventListener('change', financeUpdateMovementFields);
document.querySelector('#financeMovementForm select[name="method"]').addEventListener('change', financeUpdateMovementFields);

financeBindForm('financeTransferForm', form => {
  const from = financeFindAccount(financeGetRequired(form, 'fromAccountId'));
  const to = financeFindAccount(financeGetRequired(form, 'toAccountId'));
  const amount = financePositiveAmount(financeGetRequired(form, 'amount'));
  const date = financeGetRequired(form, 'date');
  if (!financeValidDate(date)) {
    financeNotice('Selecciona una fecha válida para la transferencia.', 'warn');
    return;
  }
  if (!financeEnsureOpen(date.slice(0, 7))) return;
  if (!from || !to || from.id === to.id || !amount) {
    financeNotice('Elige dos cuentas distintas y un monto válido.', 'warn');
    return;
  }
  if (from.createdMonth > date.slice(0, 7) || to.createdMonth > date.slice(0, 7)) {
    financeNotice('Las cuentas elegidas no existían en esa fecha.', 'warn');
    return;
  }
  if (financeAccountBalance(from.id, date) < amount) {
    financeNotice('La cuenta de origen no tiene saldo suficiente.', 'warn');
    return;
  }
  if (!financeRecord({ type: 'transfer', amount, date, fromAccountId: from.id, toAccountId: to.id })) return false;
  form.reset();
  form.elements.namedItem('date').value = financeToday;
  financeNotice('Transferencia registrada.');
  return true;
});

document.getElementById('financeFixedList').addEventListener('click', event => {
  const button = event.target.closest('[data-pay-fixed]');
  if (!button) return;
  const month = financeSelectedMonth();
  const fixed = financeState.fixedExpenses.find(item => item.id === button.dataset.payFixed);
  if (!fixed || fixed.createdMonth > month || financeIsClosed(month)) {
    financeNotice('Este gasto fijo no se puede pagar para el mes seleccionado.', 'warn');
    return;
  }
  const form = document.getElementById('financeFixedPayForm');
  form.reset();
  form.elements.namedItem('fixedExpenseId').value = fixed.id;
  document.getElementById('financeFixedPayDetails').textContent =
    `${fixed.name} · ${financeMoney(fixed.amount)} · ${financeMonthLabel(month)}`;
  const dateInput = form.elements.namedItem('date');
  dateInput.value = month === financeCurrentMonth ? financeToday : `${month}-01`;
  dateInput.min = `${month}-01`;
  dateInput.max = financeMonthEnd(month);
  financeSetSelect(
    form.elements.namedItem('accountId'),
    financeAccountOptions(account => account.type !== 'savings')
  );
  document.getElementById('financeFixedPayModal').showModal();
});

financeBindForm('financeFixedPayForm', form => {
  const month = financeSelectedMonth();
  const fixed = financeState.fixedExpenses.find(item =>
    item.id === financeGetRequired(form, 'fixedExpenseId')
  );
  const account = financeFindAccount(financeGetRequired(form, 'accountId'));
  const date = financeGetRequired(form, 'date');
  if (!financeEnsureOpen(month)) return;
  if (!fixed || !account || account.type === 'savings' || !financeValidDate(date) ||
    !date.startsWith(month) || fixed.createdMonth > month) {
    financeNotice('Revisa el gasto, la cuenta y la fecha de pago.', 'warn');
    return;
  }
  if (financeState.transactions.some(transaction =>
    transaction.type === 'fixedPayment' &&
    transaction.fixedExpenseId === fixed.id &&
    transaction.fixedMonth === month
  )) {
    financeNotice('Este gasto fijo ya tiene un pago registrado para el mes.', 'warn');
    return;
  }
  if (financeAccountBalance(account.id, date) < fixed.amount) {
    financeNotice('La cuenta de origen no tiene saldo suficiente.', 'warn');
    return;
  }
  if (!financeRecord({
    type: 'fixedPayment',
    amount: fixed.amount,
    date,
    accountId: account.id,
    fixedExpenseId: fixed.id,
    fixedMonth: month
  })) return false;
  form.reset();
  financeNotice('Gasto fijo pagado.');
  return true;
});

financeBindForm('financeCloseForm', form => {
  const month = financeSelectedMonth();
  const amount = financePositiveAmount(financeGetRequired(form, 'amount'), true);
  const from = financeFindAccount(financeGetRequired(form, 'fromAccountId'));
  const to = financeFindAccount(financeGetRequired(form, 'toAccountId'));
  if (!financeValidMonth(month) || !financeEnsureOpen(month) || amount === null) {
    financeNotice('Revisa el mes y el monto a transferir.', 'warn');
    return;
  }
  if (amount > 0 && (!from || !to || from.type === 'savings' || to.type !== 'savings' ||
    from.id === to.id || from.createdMonth > month || to.createdMonth > month)) {
    financeNotice('Para transferir a ahorros, elige una cuenta de origen y una cuenta de ahorro.', 'warn');
    return;
  }
  const closingDate = financeMonthEnd(month);
  if (amount > 0 && financeAccountBalance(from.id, closingDate) < amount) {
    financeNotice('La cuenta de origen no tiene saldo suficiente para la transferencia.', 'warn');
    return;
  }
  if (!window.confirm(`¿Cerrar ${financeMonthLabel(month)}? El cierre no se puede deshacer.`)) return;

  const originalTransactionsLength = financeState.transactions.length;
  if (amount > 0) {
    financeState.transactions.push({
      id: financeId(),
      type: 'transfer',
      amount,
      date: closingDate,
      fromAccountId: from.id,
      toAccountId: to.id
    });
  }
  const summary = financeSummary(month);
  financeState.closures.push({
    month,
    closedAt: new Date().toISOString(),
    snapshot: summary
  });
  if (financeSave()) {
    form.reset();
    const [year, monthNumber] = month.split('-').map(Number);
    const nextMonth = new Date(year, monthNumber, 1);
    financeSetMonth(`${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}`);
    financeRender();
    financeNotice(`${financeMonthLabel(month)} cerrado. Los gastos fijos quedan pendientes el próximo mes.`);
    return true;
  } else {
    financeState.transactions.length = originalTransactionsLength;
    financeState.closures.pop();
    return false;
  }
});

document.getElementById('financeExportBtn').addEventListener('click', () => {
  const backup = {
    app: '3-pilares-finanzas',
    version: 1,
    exportedAt: new Date().toISOString(),
    ...financeState
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `respaldo-finanzas-${financeToday}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

document.getElementById('financeImportInput').addEventListener('change', async event => {
  const input = event.currentTarget;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (parsed.app !== '3-pilares-finanzas' || parsed.version !== 1 || !financeValidateBackup(parsed)) {
      financeNotice('El archivo no es un respaldo de Finanzas válido o está incompleto.', 'warn');
      return;
    }
    if (!window.confirm('Esto reemplazará todos los datos financieros actuales. ¿Deseas continuar?')) return;
    const previousState = financeState;
    financeState = {
      accounts: parsed.accounts,
      cards: parsed.cards.map(card => ({
        ...card,
        openingDebt: card.openingDebt ?? 0
      })),
      fixedExpenses: parsed.fixedExpenses,
      transactions: parsed.transactions,
      closures: parsed.closures
    };
    if (financeSave()) {
      const selectedMonth = financeSelectedMonth();
      financePopulateMonthOptions();
      financeSetMonth(selectedMonth);
      financeRender();
      financeNotice('Respaldo financiero importado correctamente.');
    } else financeState = previousState;
  } catch (error) {
    console.error('Error importando respaldo financiero:', error);
    financeNotice('No se pudo leer el archivo JSON. Comprueba que sea un respaldo válido.', 'warn');
  } finally {
    input.value = '';
  }
});

function financeInitializeDates() {
  ['financeMovementForm', 'financeTransferForm', 'financeFixedPayForm'].forEach(id => {
    document.querySelector(`#${id} input[name="date"]`).value = financeToday;
  });
}

const financeLoaded = financeLoad();
financePopulateMonthOptions();
financeSetMonth(financeCurrentMonth);
if (financeLoaded) {
  financeInitializeDates();
  financeUpdateMovementFields();
  financeRender();
}
