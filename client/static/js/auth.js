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
      return;
    }

    // Case còn lại: lần đầu đăng nhập, tài khoản chưa có mật khẩu
    if (data.requireSetPassword) {
      notify(data.message || 'Vui lòng thiết lập mật khẩu cho lần đầu đăng nhập.');
      openSetPasswordOverlay(data.tempToken, data.email, data.fullName);
    }
  } catch (err) {
    notify(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Đăng nhập ngay →';
  }
});

// 1.5. Overlay thiết lập mật khẩu cho lần đầu đăng nhập (requireSetPassword)
function openSetPasswordOverlay(tempToken, email, fullName) {
  // Tránh tạo trùng nếu overlay đã tồn tại
  document.getElementById('setPasswordOverlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'setPasswordOverlay';
  overlay.style.cssText = `
    position: fixed; inset: 0; background: rgba(0,0,0,0.45);
    display: flex; align-items: center; justify-content: center; z-index: 9999;
  `;
  overlay.innerHTML = `
    <div style="background:#fff; border-radius:12px; padding:28px; max-width:380px; width:90%; box-shadow:0 12px 40px rgba(0,0,0,0.2);">
      <h3 style="margin:0 0 6px;">Thiết lập mật khẩu</h3>
      <p style="margin:0 0 16px; font-size:13px; color:#66756d;">
        Chào ${fullName || ''}, đây là lần đầu bạn đăng nhập (${email}). Vui lòng tạo mật khẩu mới để tiếp tục.
      </p>
      <form id="setPasswordForm">
        <input type="password" id="spNewPassword" placeholder="Mật khẩu mới (tối thiểu 6 ký tự)" required minlength="6"
          style="width:100%; padding:10px; margin-bottom:10px; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;" />
        <input type="password" id="spConfirmPassword" placeholder="Xác nhận mật khẩu" required minlength="6"
          style="width:100%; padding:10px; margin-bottom:16px; border:1px solid #ddd; border-radius:8px; box-sizing:border-box;" />
        <button type="submit" id="spSubmitBtn"
          style="width:100%; padding:10px; background:#1f6d50; color:#fff; border:none; border-radius:8px; cursor:pointer; font-weight:600;">
          Xác nhận & Đăng nhập
        </button>
      </form>
    </div>
  `;
  document.body.appendChild(overlay);

  document.getElementById('setPasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const newPassword = document.getElementById('spNewPassword').value;
    const confirmPassword = document.getElementById('spConfirmPassword').value;
    const submitBtn = document.getElementById('spSubmitBtn');

    if (newPassword !== confirmPassword) {
      notify('Mật khẩu xác nhận không khớp!');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Đang xử lý...';

    try {
      const res = await fetch('/api/auth/first-login-set-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tempToken, newPassword, confirmPassword }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Thiết lập mật khẩu thất bại');

      localStorage.setItem('cafelink-token', result.accessToken);
      localStorage.setItem('cafelink-user', JSON.stringify(result.user));
      localStorage.setItem('cafelink-role', result.user.role);
      notify(result.message || 'Thiết lập mật khẩu thành công!');
      setTimeout(() => window.location.replace('/'), 300);
    } catch (err) {
      notify(err.message);
      submitBtn.disabled = false;
      submitBtn.textContent = 'Xác nhận & Đăng nhập';
    }
  });
}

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