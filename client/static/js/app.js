import { state } from './state.js';
import { api } from './api.js';
import { renderDashboard } from './modules/dashboard.js';
import { renderCafes } from './modules/cafes.js';
import { renderHrs } from './modules/hrs.js';
import { renderInvoices } from './modules/invoices.js';
import { renderReconciliations } from './modules/reconcile.js';
import { loadProfile } from './modules/profile.js';
import { showCafeQuickDetail } from './modules/cafes.js';
import { showHrQuickDetail } from './modules/hrs.js';
import { notify, showView, applyIdentity, logout, showConfirmModal } from './ui.js';
import { renderWallet } from './modules/wallet.js';

export async function loadData() {
  if (!state.token) return;
  try {
    const [dash, cafes, invoices, reconciles, tiers] = await Promise.all([
      api('/api/dashboard').catch(() => null),
      api('/api/cafes').catch(() => []),
      api('/api/invoices').catch(() => []),
      api('/api/reconciliations').catch(() => []),
      api('/api/partner-tiers').catch(() => []),
    ]);

    state.dashboard = dash || {};
    state.cafes = Array.isArray(cafes) ? cafes : [];
    state.invoices = Array.isArray(invoices) ? invoices : [];
    state.reconciliations = Array.isArray(reconciles) ? reconciles : [];
    state.tiers = Array.isArray(tiers) ? tiers : [];

    if (state.role === 'admin') {
      state.hrs = await api('/api/hrs').catch(() => []);
    }
    updateHeaderWallet();
    renderDashboard();
    renderCafes();
    renderHrs();
    renderInvoices();
    renderReconciliations();
    renderWallet();
    renderSelects();
  } catch (error) {
    console.error('Lỗi loadData:', error);
  }
}

function renderSelects() {
  const cafeOptions = (state.cafes || []).map(c => `<option value="${c.id}">${c.name}</option>`).join('');
  const invoiceSelect = document.querySelector('#invoiceForm select[name="cafeId"]');
  const topupSelect = document.getElementById('topupCafeSelect');
  const assignCafeSelect = document.getElementById('assignCafeSelect');
  const assignHrSelect = document.getElementById('assignHrSelect');
  const tierSelect = document.getElementById('cafeTierSelect');

  if (invoiceSelect) invoiceSelect.innerHTML = cafeOptions;
  if (topupSelect) topupSelect.innerHTML = cafeOptions;
  if (assignCafeSelect) assignCafeSelect.innerHTML = cafeOptions;
  if (assignHrSelect && state.hrs) {
    assignHrSelect.innerHTML = (state.hrs || []).map(h => `<option value="${h.id}">${h.full_name} (${h.email})</option>`).join('');
  }
  if (tierSelect && state.tiers) {
    tierSelect.innerHTML = (state.tiers || []).map(t => `<option value="${t.id}">${t.name} (${t.default_commission_rate}%)</option>`).join('');
  }
}

// BẮT SỰ KIỆN CLICK TOÀN CỤC
document.addEventListener('click', async (e) => {
  // 1. CHUYỂN TAB VIEW (ĐẶT LÊN ĐẦU TIÊN ĐỂ ƯU TIÊN TUYỆT ĐỐI)
  const targetView = e.target.closest('[data-view]');
  if (targetView) {
    e.preventDefault();
    const id = targetView.dataset.view;
    if (id) {
      showView(id);
      window.location.hash = id;
      if (id === 'profile') loadProfile();
      if (id === 'wallet') renderWallet();
    }
    const roleMenu = document.getElementById('roleMenu');
    roleMenu?.classList.remove('open');
    return;
  }

  // 2. Mở/Đóng Menu User
  const userBtn = e.target.closest('#userMenuBtn');
  const roleMenu = document.getElementById('roleMenu');
  if (userBtn) {
    e.preventDefault();
    e.stopPropagation();
    roleMenu?.classList.toggle('open');
    return;
  }

  if (roleMenu && !e.target.closest('#roleMenu')) {
    roleMenu.classList.remove('open');
  }

  // 3. Nút Đăng xuất
  if (e.target.closest('#logoutBtn')) {
    e.preventDefault();
    logout();
    return;
  }

  // 4. Mở Modal Popup
  const modalBtn = e.target.closest('[data-modal]');
  if (modalBtn) {
    e.preventDefault();
    document.getElementById(modalBtn.dataset.modal)?.classList.add('open');
    return;
  }

  // 5. Toggle hộp thêm quán trong modal HR
  const toggleBtn = e.target.closest('#toggleAssignBoxBtn');
  if (toggleBtn) {
    e.preventDefault();
    const dropdownBox = document.getElementById('quickAssignDropdownContainer');
    if (dropdownBox) {
      const isVisible = dropdownBox.style.display === 'block';
      dropdownBox.style.display = isVisible ? 'none' : 'block';
      toggleBtn.textContent = isVisible ? '＋ Thêm quán' : '✕ Đóng';
    }
    return;
  }

  // 6. Đổi trạng thái HR nhanh ngoài bảng (Có popup xác nhận)
  const tableToggleBtn = e.target.closest('.btn-toggle-hr-status');
  if (tableToggleBtn) {
    e.preventDefault();
    const hrId = tableToggleBtn.dataset.id;
    const currentStatus = tableToggleBtn.dataset.current === 'true';
    const nextStatus = !currentStatus;
    const statusText = nextStatus ? 'kích hoạt lại đi làm' : 'chuyển sang đã nghỉ việc';

    showConfirmModal(
      'Xác nhận trạng thái nhân sự',
      `Bạn có muốn ${statusText} cho nhân sự HR này không?`,
      async () => {
        try {
          const res = await api(`/api/hrs/${hrId}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ isActive: nextStatus }),
          });
          await loadData();
          notify(res.message || 'Đã cập nhật trạng thái nhân sự!');
        } catch (err) {
          notify(err.message);
        }
      },
      !nextStatus
    );
    return;
  }

  // 7. Đổi trạng thái HR bên trong Modal chi tiết (Có popup xác nhận)
  const toggleStatusBtn = e.target.closest('#toggleHrActiveBtn');
  if (toggleStatusBtn) {
    e.preventDefault();
    const hrId = toggleStatusBtn.dataset.hrId;
    const currentStatus = toggleStatusBtn.dataset.currentStatus === 'true';
    const nextStatus = !currentStatus;
    const statusText = nextStatus ? 'kích hoạt lại đi làm' : 'chuyển sang đã nghỉ việc';

    showConfirmModal(
      'Xác nhận trạng thái nhân sự',
      `Bạn có muốn ${statusText} cho nhân sự HR này không?`,
      async () => {
        try {
          const res = await api(`/api/hrs/${hrId}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ isActive: nextStatus }),
          });
          await loadData();
          showHrQuickDetail(hrId);
          notify(res.message || 'Đã cập nhật trạng thái nhân sự!');
        } catch (err) {
          notify(err.message);
        }
      },
      !nextStatus
    );
    return;
  }

  // 8. Xem nhanh chi tiết Quán Cafe khi bấm nút Xem hoặc dòng
  const viewCafeBtn = e.target.closest('.btn-view-cafe') || e.target.closest('[data-quick-cafe]');
  if (viewCafeBtn && !e.target.closest('[data-cafe-action]')) {
    e.preventDefault();
    const cafeId = viewCafeBtn.dataset.id || viewCafeBtn.dataset.quickCafe || viewCafeBtn.closest('[data-cafe-id]')?.dataset.cafeId;
    if (cafeId) showCafeQuickDetail(cafeId);
    return;
  }

  // 9. Xem nhanh chi tiết Nhân sự HR khi bấm nút Xem
  const viewHrBtn = e.target.closest('.btn-view-hr') || e.target.closest('[data-quick-hr]');
  if (viewHrBtn) {
    e.preventDefault();
    const hrId = viewHrBtn.dataset.id || viewHrBtn.dataset.quickHr || viewHrBtn.closest('[data-hr-id]')?.dataset.hrId;
    if (hrId) showHrQuickDetail(hrId);
    return;
  }

  // 10. Kích hoạt / Tạm dừng quán (Có popup xác nhận)
  const toggleCafe = e.target.closest('[data-cafe-action="toggle-status"]');
  if (toggleCafe) {
    e.preventDefault();
    const current = toggleCafe.dataset.current;
    const nextStatus = current === 'active' ? 'paused' : 'active';
    const actionName = nextStatus === 'active' ? 'kích hoạt hợp tác' : 'tạm dừng hợp tác';

    showConfirmModal(
      'Xác nhận thay đổi đối tác',
      `Bạn có chắc chắn muốn ${actionName} với quán cafe này không?`,
      async () => {
        try {
          await api(`/api/cafes/${toggleCafe.dataset.id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: nextStatus }),
          });
          await loadData();
          notify(`Đã cập nhật trạng thái quán thành công!`);
        } catch (err) {
          notify(err.message);
        }
      },
      nextStatus === 'paused'
    );
    return;
  }

  // 11. Duyệt / Từ chối hóa đơn (Có popup xác nhận)
  const invoiceAction = e.target.closest('[data-invoice-action]');
  if (invoiceAction) {
    e.preventDefault();
    const status = invoiceAction.dataset.invoiceAction;
    const isApprove = status === 'approved';
    const actionTitle = isApprove ? 'Duyệt hóa đơn ứng viên' : 'Từ chối hóa đơn';
    const actionDesc = isApprove 
      ? 'Hành động này sẽ tiến hành trừ Coin trong ví của quán. Bạn có chắc chắn muốn duyệt?' 
      : 'Bạn có chắc chắn muốn từ chối hóa đơn này không?';

    showConfirmModal(
      actionTitle,
      actionDesc,
      async () => {
        try {
          await api(`/api/invoices/${invoiceAction.dataset.id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status }),
          });
          await loadData();
          notify(isApprove ? 'Đã duyệt hóa đơn & trừ Coin thành công!' : 'Đã từ chối hóa đơn!');
        } catch (err) {
          notify(err.message);
        }
      },
      !isApprove
    );
    return;
  }
});

// Lắng nghe thay đổi hash trên URL
window.addEventListener('hashchange', () => {
  const hash = window.location.hash.replace('#', '');
  if (hash) {
    showView(hash);
    if (hash === 'profile') loadProfile();
  }
});

// Đóng Modal khi bấm nền ngoài hoặc nút ×
document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.classList.contains('close')) {
      backdrop.classList.remove('open');
    }
  });
});

// Xử lý Submit các Form
document.getElementById('cafeForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form).entries());
  try {
    await api('/api/cafes', { method: 'POST', body: JSON.stringify(data) });
    document.getElementById('cafeModal')?.classList.remove('open');
    form.reset();
    await loadData();
    notify('Đã thêm đối tác quán thành công!');
  } catch (err) {
    notify(err.message);
  }
});

document.getElementById('hrForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form).entries());
  try {
    const res = await api('/api/hrs', { method: 'POST', body: JSON.stringify(data) });
    document.getElementById('hrModal')?.classList.remove('open');
    form.reset();
    await loadData();
    notify(res.message || 'Đã tạo tài khoản HR thành công!');
  } catch (err) {
    notify(err.message);
  }
});

document.getElementById('assignForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form).entries());
  try {
    await api('/api/hrs/assign', { method: 'POST', body: JSON.stringify(data) });
    document.getElementById('assignModal')?.classList.remove('open');
    form.reset();
    await loadData();
    notify('Đã phân công HR phụ trách quán thành công!');
  } catch (err) {
    notify(err.message);
  }
});

document.getElementById('topupForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const waitingBox = document.getElementById('paymentWaitingStatus');
  const submitBtn = document.getElementById('topupSubmitBtn');

  submitBtn.disabled = true;
  waitingBox.style.display = 'block';
  waitingBox.textContent = "⏳ Hệ thống đang chờ tín hiệu xác nhận từ SePay. Vui lòng đợi trong giây lát...";

  // Đóng modal sau 3 giây và thông báo người dùng
  setTimeout(() => {
    document.getElementById('topupModal')?.classList.remove('open');
    form.reset();
    submitBtn.disabled = false;
    waitingBox.style.display = 'none';
    
    // Tải lại dữ liệu ví nếu webhook SePay đã kịp bắn về
    loadData();
    notify('Đã ghi nhận yêu cầu! Số dư sẽ tự động cập nhật ngay khi ngân hàng xác nhận giao dịch.');
  }, 3000);
});

document.getElementById('invoiceForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form).entries());
  data.amount = Number(data.amount);
  try {
    await api('/api/invoices', { method: 'POST', body: JSON.stringify(data) });
    document.getElementById('invoiceModal')?.classList.remove('open');
    form.reset();
    await loadData();
    notify('Đã gửi hóa đơn ứng viên thành công!');
  } catch (err) {
    notify(err.message);
  }
});

document.querySelector('.mobile-menu')?.addEventListener('click', () => {
  document.querySelector('.sidebar')?.classList.toggle('open');
});

// Xử lý Phân công nhanh HR ngay trong Modal xem nhanh
document.getElementById('quickAssignForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = Object.fromEntries(new FormData(form).entries());
  const btn = document.getElementById('quickAssignBtn');

  if (!data.hrUserId || !data.cafeId) {
    return notify('Vui lòng chọn quán cafe!');
  }

  btn.disabled = true;
  btn.textContent = 'Đang gán...';

  try {
    await api('/api/hrs/assign', { method: 'POST', body: JSON.stringify(data) });
    await loadData();
    
    const updatedHr = (state.hrs || []).find(h => String(h.id) === String(data.hrUserId));
    if (updatedHr) {
      showHrQuickDetail(updatedHr.id);
    }
    notify('Đã gán thêm quán thành công!');
  } catch (err) {
    notify(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Xác nhận gán';
  }
});

// Cập nhật ví lên header
async function updateHeaderWallet() {
  const badge = document.getElementById('headerWalletBadge');
  if (!badge) return;

  try {
    // Gọi API lấy ví cá nhân trực tiếp thay vì cộng dồn quán
    const wallet = await api('/api/wallets/me').catch(() => null);
    if (wallet) {
      const coinVal = Number(wallet.coin_balance || 0);
      const pointVal = Number(wallet.point_balance || 0);

      document.getElementById('headerCoinVal').textContent = new Intl.NumberFormat('vi-VN').format(Math.round(coinVal));
      document.getElementById('headerPointVal').textContent = new Intl.NumberFormat('vi-VN').format(Math.round(pointVal));
      badge.style.display = 'flex';
    } else {
      badge.style.display = 'none';
    }
  } catch (e) {
    badge.style.display = 'none';
  }
}

// KHỞI CHẠY HỆ THỐNG
async function init() {
  // Thêm đoạn này vào đầu hoặc trong hàm init() của file app.js
function checkAuthAndToggleView() {
    const token = localStorage.getItem('cafelink-token');
    const loginContainer = document.getElementById('loginViewContainer');
    const appContainer = document.getElementById('appViewContainer');

    if (!token) {
        // Chưa đăng nhập -> Hiện màn hình đăng nhập, ẩn khung quản trị
        if (loginContainer) loginContainer.style.display = 'block';
        if (appContainer) appContainer.style.display = 'none';
        document.body.className = 'auth-mode';
        return false;
    } else {
        // Đã đăng nhập -> Hiện khung quản trị, ẩn màn hình đăng nhập
        if (loginContainer) loginContainer.style.display = 'none';
        if (appContainer) appContainer.style.display = 'block';
        document.body.className = '';
        return true;
    }
}

// Gọi kiểm tra ngay khi load file app.js
if (!checkAuthAndToggleView()) {
    // Nếu chưa đăng nhập thì lắng nghe submit form login trực tiếp tại đây
    document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('loginEmail').value.trim();
        const password = document.getElementById('loginPassword').value;
        try {
            const res = await fetch('https://michelinkafe.onrender.com/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Lỗi đăng nhập');
            
            if (data.accessToken) {
                localStorage.setItem('cafelink-token', data.accessToken);
                localStorage.setItem('cafelink-user', JSON.stringify(data.user));
                localStorage.setItem('cafelink-role', data.user.role);
                window.location.reload(); // Tải lại để chuyển sang giao diện Dashboard
            }
        } catch (err) {
            alert(err.message);
        }
    });
}

  if (!state.token) return logout();

  try {
    const me = await api('/api/auth/me');
    state.user = { id: me.sub, name: me.name, role: me.role, cafeId: me.cafeId };
    state.role = me.role;
    localStorage.setItem('cafelink-role', me.role);
    applyIdentity();
  } catch {
    return logout();
  }

  await loadData();

  const hash = window.location.hash.replace('#', '') || 'dashboard';
  showView(hash);
  if (hash === 'profile') loadProfile();
  updateHeaderWallet();
}

init();