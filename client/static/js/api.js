import { state } from './state.js';

// Tự động nhận diện môi trường: Nếu chạy máy nhà thì dùng Local, lên mạng thì dùng Render
const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
const API_BASE_URL = isLocal ? '' : 'https://michelincafe.onrender.com';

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