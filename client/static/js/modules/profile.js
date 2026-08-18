import { api } from '../api.js';
import { notify } from '../ui.js';
import { state, initials } from '../state.js';

export async function loadProfile() {
  try {
    const profile = await api('/api/auth/profile');

    // 1. Điền thông tin cá nhân
    const fn = document.getElementById('profFullName');
    const em = document.getElementById('profEmail');
    const ph = document.getElementById('profPhone');
    const ic = document.getElementById('profIdentityCard');

    if (fn) fn.value = profile.full_name || '';
    if (em) em.value = profile.email || '';
    if (ph) ph.value = profile.phone || '';
    if (ic) ic.value = profile.identity_card || '';

    // 2. Điền thông tin Header Avatar Banner
    const userRole = profile.role;
    const heroName = document.getElementById('profHeroName');
    const heroEmail = document.getElementById('profHeroEmail');
    const heroPhone = document.getElementById('profHeroPhone');
    const heroAvatar = document.getElementById('profHeroAvatar');
    const roleBadge = document.getElementById('profileRoleBadge');

    const roleNameMap = {
      admin: 'Quản trị viên',
      partner: 'Chủ quán đối tác',
      hr: 'Nhân sự HR',
    };

    if (heroName) heroName.textContent = profile.full_name || 'Người dùng CaféLink';
    if (heroEmail) heroEmail.textContent = profile.email || '';
    if (heroPhone) heroPhone.textContent = profile.phone ? `SĐT: ${profile.phone}` : 'Chưa cập nhật SĐT';
    if (heroAvatar) heroAvatar.textContent = initials(profile.full_name || 'CL');
    if (roleBadge) roleBadge.textContent = roleNameMap[userRole] || 'Thành viên';

    // 3. PHÂN QUYỀN HIỂN THỊ CHÍNH XÁC
    const partnerFields = document.getElementById('partnerCafeFields');
    const cardTitle = document.getElementById('profCardTitle');
    const cardSub = document.getElementById('profCardSub');

    if (userRole === 'partner') {
      if (partnerFields) partnerFields.style.setProperty('display', 'flex', 'important');
      if (cardTitle) cardTitle.textContent = 'Thông tin cá nhân & Quán đối tác';
      if (cardSub) cardSub.textContent = 'Thông tin người đại diện và cơ sở quán liên kết';

      const cn = document.getElementById('profCafeName');
      const ca = document.getElementById('profCafeAddress');
      const ba = document.getElementById('profBankAccount');
      const cr = document.getElementById('profCommissionRate');

      if (cn) cn.value = profile.cafe_name || '';
      if (ca) ca.value = profile.cafe_address || '';
      if (ba) ba.value = profile.bank_account || '';
      if (cr) cr.value = `${profile.commission_rate || 20}%`;
    } else {
      // ẨN HOÀN TOÀN ĐỐI VỚI HR VÀ ADMIN
      if (partnerFields) partnerFields.style.setProperty('display', 'none', 'important');
      if (cardTitle) cardTitle.textContent = 'Thông tin cá nhân';
      if (cardSub) cardSub.textContent = 'Thông tin tài khoản định danh của bạn trên hệ thống';
    }
  } catch (err) {
    console.error('Lỗi loadProfile:', err);
  }
}

// Xử lý lưu thông tin cá nhân
document.getElementById('profileInfoForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form).entries());
  const btn = document.getElementById('saveProfileBtn');

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang lưu...';
  }

  try {
    const res = await api('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
    notify(res.message || 'Cập nhật thông tin thành công!');

    if (data.fullName && state.user) {
      state.user.name = data.fullName;
      localStorage.setItem('cafelink-user', JSON.stringify(state.user));

      const roleName = document.getElementById('roleName');
      const welcomeName = document.getElementById('welcomeName');
      const roleAvatar = document.getElementById('roleAvatar');
      const heroName = document.getElementById('profHeroName');
      const heroAvatar = document.getElementById('profHeroAvatar');

      if (roleName) roleName.textContent = data.fullName;
      if (welcomeName) welcomeName.textContent = data.fullName;
      if (roleAvatar) roleAvatar.textContent = initials(data.fullName);
      if (heroName) heroName.textContent = data.fullName;
      if (heroAvatar) heroAvatar.textContent = initials(data.fullName);
    }
    if (data.phone) {
      const heroPhone = document.getElementById('profHeroPhone');
      if (heroPhone) heroPhone.textContent = `SĐT: ${data.phone}`;
    }
  } catch (err) {
    notify(err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Lưu thay đổi thông tin';
    }
  }
});

// Xử lý đổi mật khẩu
document.getElementById('profilePasswordForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form).entries());

  if (data.newPassword !== data.confirmPassword) {
    notify('Mật khẩu xác nhận không khớp!');
    return;
  }

  const btn = document.getElementById('savePasswordBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang cập nhật...';
  }

  try {
    const res = await api('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({
        fullName: document.getElementById('profFullName')?.value || '',
        ...data,
      }),
    });
    notify(res.message || 'Đổi mật khẩu thành công!');
    form.reset();
  } catch (err) {
    notify(err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Cập nhật mật khẩu';
    }
  }
});