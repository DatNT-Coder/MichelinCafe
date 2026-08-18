import { state, vnd } from '../state.js';

export function renderDashboard() {
  const stats = document.querySelectorAll('.stat-card');
  if (stats[0]) stats[0].querySelector('strong').innerHTML = `${vnd(state.dashboard?.revenue || 0)}`;
  if (stats[1]) stats[1].querySelector('strong').innerHTML = `${vnd(state.dashboard?.commission || 0)}`;
  if (stats[2]) stats[2].querySelector('strong').innerHTML = `${state.dashboard?.candidates || 0} <small>người</small>`;
  if (stats[3]) stats[3].querySelector('strong').innerHTML = `${state.cafes?.length || 0} <small>quán</small>`;

  const sideCafePill = document.getElementById('sideCafePill');
  const sideHrPill = document.getElementById('sideHrPill');
  const sideInvoicePill = document.getElementById('sideInvoicePill');

  if (sideCafePill) sideCafePill.textContent = state.cafes?.length || 0;
  if (sideHrPill) sideHrPill.textContent = state.hrs?.length || 0;
  if (sideInvoicePill) sideInvoicePill.textContent = state.dashboard?.pendingInvoices || 0;
}