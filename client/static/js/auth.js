import { notify, safeFetchJson } from './ui.js';

let temp2FAToken = '';
let targetUserEmail = '';

export function switchForm(activeWrapId) {
  document.querySelectorAll('.form-wrapper').forEach(w => w.classList.remove('active'));
  document.getElementById(activeWrapId)?.classList.add('active');
}

export function fillAccount(email) {
  document.getElementById('loginEmail').value = email;
  document.getElementById('loginPassword').value = 'CafeLink@2026';
  notify(`Đã điền: ${email}`);
}

window.fillAccount = fillAccount;

// 1. Submit Login
document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const btn = document.getElementById('loginBtn');

  btn.disabled = true;
  btn.textContent = 'Đang kiểm tra...';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Lỗi đăng nhập');

    if (!data.require2FA && data.accessToken) {
      localStorage.setItem('cafelink-token', data.accessToken);
      localStorage.setItem('cafelink-user', JSON.stringify(data.user));
      localStorage.setItem('cafelink-role', data.user.role);
      notify('Đăng nhập thành công!');
      setTimeout(() => window.location.replace('/'), 300);
      return;
    }

    if (data.require2FA) {
      temp2FAToken = data.tempToken;
      targetUserEmail = data.email;
      document.getElementById('twoFaTargetDesc').innerHTML = `Mã xác thực đã gửi đến: <b>${data.email}</b>`;
      notify(data.message);
      switchForm('twoFactorWrap');
      document.getElementById('otpCode').focus();
    }
  } catch (err) {
    notify(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Đăng nhập ngay →';
  }
});

// 2. Submit 2FA
document.getElementById('twoFaForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = document.getElementById('otpCode').value.trim();
  const btn = document.getElementById('verify2faBtn');
  btn.disabled = true;

  try {
    const res = await fetch('/api/auth/verify-2fa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tempToken: temp2FAToken, code }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Mã OTP không đúng');

    localStorage.setItem('cafelink-token', data.accessToken);
    localStorage.setItem('cafelink-user', JSON.stringify(data.user));
    localStorage.setItem('cafelink-role', data.user.role);
    notify('Xác thực thành công!');
    setTimeout(() => window.location.replace('/'), 300);
  } catch (err) {
    notify(err.message);
    btn.disabled = false;
  }
});

// 3. Tự động kiểm tra URL kích hoạt tài khoản HR
const urlParams = new URLSearchParams(window.location.search);
const actToken = urlParams.get('activate_token');
const actEmail = urlParams.get('email');

if (actToken && actEmail) {
  document.getElementById('activateToken').value = actToken;
  document.getElementById('activateEmail').value = actEmail;
  document.getElementById('activateEmailDisplay').textContent = actEmail;
  switchForm('activateWrap');
}

// 4. Submit Kích hoạt HR
document.getElementById('activateForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const token = document.getElementById('activateToken').value;
  const email = document.getElementById('activateEmail').value;
  const password = document.getElementById('activatePassword').value;

  try {
    const res = await fetch('/api/auth/activate-account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Kích hoạt thất bại');
    notify(data.message);
    setTimeout(() => {
      window.history.replaceState({}, document.title, '/login');
      document.getElementById('loginEmail').value = email;
      switchForm('loginFormWrap');
    }, 1200);
  } catch (err) {
    notify(err.message);
  }
});