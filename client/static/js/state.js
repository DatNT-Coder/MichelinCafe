export const state = {
  token: localStorage.getItem('cafelink-token'),
  role: localStorage.getItem('cafelink-role') || 'admin',
  user: JSON.parse(localStorage.getItem('cafelink-user') || 'null'),
  cafes: [],
  hrs: [],
  tiers: [],
  invoices: [],
  dashboard: null,
  reconciliations: [],
};

export const vnd = (n) => `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(n) || 0))} ₫`;
export const shortId = (id, prefix) => `#${prefix}-${String(id || '').slice(0, 8).toUpperCase()}`;
export const initials = (name) => (name || 'CL').split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();