import { state } from './state.js';

// Frontend và backend Flask giờ chạy chung 1 domain (Vercel), nên luôn
// gọi API bằng đường dẫn tương đối. Không cần domain riêng cho API nữa.
const API_BASE_URL = '';

export async function api(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (!(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
    if (state.token) headers.Authorization = `Bearer ${state.token}`;

    // Tự động ghép nối URL chuẩn xác
    const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
    
    const response = await fetch(url, { ...options, headers });
    const payload = await response.json().catch(() => ({}));
    
    if (!response.ok) throw new Error(payload.error || `Lỗi hệ thống (${response.status})`);
    return payload;
}