import { state, initials } from './state.js';

export const titles = {
  dashboard: 'Tổng quan',
  analytics: 'Phân tích',
  cafes: 'Quản lý đối tác quán',
  hrManagement: 'Quản lý nhân viên HR',
  invoices: 'Hóa đơn ứng viên',
  reconcile: 'Phiếu đối soát',
  attendance: 'Chấm công',
  wallet: 'Ví Coin & Point',
  profile: 'Hồ sơ cá nhân',
  programs: 'Chương trình',
  settings: 'Cấu hình',
};

const roleProfiles = {
  admin: { label: 'Quản trị viên', initials: 'AD', body: 'role-admin' },
  partner: { label: 'Cổng đối tác', initials: 'PT', body: 'role-partner' },
  hr: { label: 'Nhân viên HR', initials: 'HR', body: 'role-hr' },
};

export function notify(message) {
  const toast = document.getElementById('toast');
  if (!toast) return alert(message);
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2800);
}

// HÀM CHUYỂN TAB VIEW AN TOÀN
export function showView(id) {
  if (!id) return;
  const targetView = document.getElementById(id);
  if (!targetView) return;

  // 1. Đổi class current cho các section view
  document.querySelectorAll('.view').forEach((view) => {
    view.classList.toggle('current', view.id === id);
  });

  // 2. Đổi class active cho các menu item
  document.querySelectorAll('.nav-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.view === id);
  });

  // 3. Cập nhật tiêu đề trang
  const titleElem = document.getElementById('page-title');
  if (titleElem) {
    titleElem.textContent = titles[id] || 'Tổng quan';
  }

  // 4. Đóng sidebar mobile & cuộn lên đầu
  document.querySelector('.sidebar')?.classList.remove('open');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function applyIdentity() {
  const role = state.user?.role || state.role || 'admin';
  const profile = roleProfiles[role] || roleProfiles.admin;
  document.body.className = profile.body;

  const displayName = state.user?.name || profile.label;
  const rName = document.getElementById('roleName');
  const rLabel = document.getElementById('roleLabel');
  const rAvatar = document.getElementById('roleAvatar');
  const welcomeName = document.getElementById('welcomeName');

  if (rName) rName.textContent = displayName;
  if (rLabel) rLabel.textContent = profile.label;
  if (rAvatar) rAvatar.textContent = initials(displayName || profile.initials);
  if (welcomeName) welcomeName.textContent = displayName;
}

export function logout() {
  localStorage.removeItem('cafelink-token');
  localStorage.removeItem('cafelink-user');
  localStorage.removeItem('cafelink-role');
  window.location.replace('/login');
}

export function showConfirmModal(title, message, onConfirm, isDanger = false) {
  const modal = document.getElementById('globalConfirmModal');
  const titleEl = document.getElementById('confirmTitle');
  const msgEl = document.getElementById('confirmMessage');
  const confirmBtn = document.getElementById('globalConfirmBtn');
  const iconEl = document.getElementById('confirmIcon');

  if (!modal) return;

  if (titleEl) titleEl.textContent = title;
  if (msgEl) msgEl.textContent = message;
  
  if (isDanger) {
    if (iconEl) iconEl.textContent = '🛑';
    if (confirmBtn) confirmBtn.style.background = '#b9382e';
  } else {
    if (iconEl) iconEl.textContent = '⚡';
    if (confirmBtn) confirmBtn.style.background = '#1f6d50';
  }

  modal.classList.add('open');

  // Gỡ sự kiện cũ và gán sự kiện xác nhận mới
  const newBtn = confirmBtn.cloneNode(true);
  confirmBtn.parentNode.replaceChild(newBtn, confirmBtn);

  newBtn.addEventListener('click', async () => {
    modal.classList.remove('open');
    if (typeof onConfirm === 'function') {
      await onConfirm();
    }
  });
}