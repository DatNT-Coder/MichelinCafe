import { state } from './state.js';

// Tự động phân biệt môi trường Local và Production (Render)
const API_BASE_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? '' // Để trống nếu dùng proxy ở vite/webpack local, hoặc điền 'http://127.0.0.1:5000'
  : 'https://michelinkafe.onrender.com'; // URL Backend trên Render của bạn

export async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  if (state.token) headers.Authorization = `Bearer ${state.token}`;

  // Nối API_BASE_URL vào trước đường dẫn path
  const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;

  const response = await fetch(url, { ...options, headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Lỗi máy chủ (${response.status})`);
  return payload;
}