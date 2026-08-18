import { state, initials } from '../state.js';

export function renderHrs() {
  const table = document.querySelector('.hr-list');
  if (!table) return;

  table.innerHTML = `
    <div class="tr th" style="grid-template-columns: 1.8fr 1.6fr 1.4fr 1.4fr 0.8fr 1fr;">
      <span>Nhân sự HR</span>
      <span>Liên hệ & CCCD</span>
      <span>Quán phụ trách</span>
      <span>Ứng viên / Đơn</span>
      <span>Trạng thái</span>
      <span>Thao tác</span>
    </div>
    ${(state.hrs || []).map((hr) => `
      <div class="tr row-hover" style="grid-template-columns: 1.8fr 1.6fr 1.4fr 1.4fr 0.8fr 1fr;" data-hr-id="${hr.id}">
        <span class="cafe-cell">
          <b class="avatar small">${initials(hr.full_name)}</b>
          <span>
            <b>${hr.full_name}</b>
            <small>${hr.email}</small>
          </span>
        </span>
        <span>
          <b>${hr.phone || 'Chưa cập nhật'}</b>
          <small>CCCD: ${hr.identity_card || 'N/A'}</small>
        </span>
        <span><small>${hr.assigned_cafes || 'Chưa nhận ca quán nào'}</small></span>
        <span>
          <b>${hr.total_candidates || 0} ứng viên</b>
          <small>${hr.submitted_invoices || 0} đơn nộp</small>
        </span>
        <span>
          <b class="status ${hr.is_active ? 'paid' : 'rejected'}">${hr.is_active ? 'Đang làm việc' : 'Đã nghỉ việc'}</b>
        </span>
        <span class="row-actions" style="gap: 4px;">
          <button type="button" class="btn-view-hr" data-id="${hr.id}" title="Xem chi tiết">👁 Xem</button>
          <button type="button" class="btn-toggle-hr-status" data-id="${hr.id}" data-current="${hr.is_active}" title="Chuyển trạng thái">
            ${hr.is_active ? '🛑 Nghỉ' : '🟢 Bật'}
          </button>
        </span>
      </div>
    `).join('') || '<div class="empty-row">Chưa có tài khoản HR nào.</div>'}
  `;
}

export function showHrQuickDetail(hrId) {
  const hr = (state.hrs || []).find((h) => String(h.id) === String(hrId));
  if (!hr) return;

  const avatar = document.getElementById('quickHrAvatar');
  const name = document.getElementById('quickHrName');
  const statusBadge = document.getElementById('quickHrStatusBadge');
  const toggleBtn = document.getElementById('toggleHrActiveBtn');
  const email = document.getElementById('quickHrEmail');
  const phone = document.getElementById('quickHrPhone');
  const identity = document.getElementById('quickHrIdentity');
  const stats = document.getElementById('quickHrStats');
  const cafesContainer = document.getElementById('quickHrCafesList');
  const createdAt = document.getElementById('quickHrCreatedAt');
  const assignHrIdInput = document.getElementById('quickAssignHrId');
  const cafeSelect = document.getElementById('quickAssignCafeSelect');
  const dropdownBox = document.getElementById('quickAssignDropdownContainer');

  if (avatar) avatar.textContent = initials(hr.full_name || 'HR');
  if (name) name.textContent = hr.full_name || 'Nhân sự HR';
  
  if (statusBadge) {
    statusBadge.className = `status ${hr.is_active ? 'paid' : 'rejected'}`;
    statusBadge.textContent = hr.is_active ? 'Đang làm việc' : 'Đã nghỉ việc';
  }
  
  if (toggleBtn) {
    toggleBtn.textContent = hr.is_active ? '🛑 Chuyển thành Đã nghỉ' : '🟢 Kích hoạt lại đi làm';
    toggleBtn.dataset.hrId = hr.id;
    toggleBtn.dataset.currentStatus = hr.is_active;
  }

  if (email) email.textContent = hr.email || '-';
  if (phone) phone.textContent = hr.phone || 'Chưa cập nhật SĐT';
  if (identity) identity.textContent = hr.identity_card || 'Chưa cập nhật CCCD';
  if (stats) stats.textContent = `${hr.total_candidates || 0} ứng viên (${hr.submitted_invoices || 0} hóa đơn)`;
  if (createdAt) {
    createdAt.textContent = `Ngày tham gia: ${hr.created_at ? new Date(hr.created_at).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'Không có thông tin'}`;
  }
  if (assignHrIdInput) assignHrIdInput.value = hr.id;
  if (dropdownBox) dropdownBox.style.display = 'none';

  if (cafesContainer) {
    const rawCafes = hr.assigned_cafes || '';
    if (!rawCafes || rawCafes === 'Chưa nhận ca quán nào') {
      cafesContainer.innerHTML = `<span style="font-size: 13px; color: var(--muted);">Chưa nhận ca quán nào</span>`;
    } else {
      const cafeList = rawCafes.split(',').map(c => c.trim());
      cafesContainer.innerHTML = cafeList.map(c => `
        <span style="background: #e2f0e8; color: #1f6d50; padding: 4px 10px; border-radius: 6px; font-size: 12.5px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px;">
          ☕ ${c}
        </span>
      `).join('');
    }
  }

  if (cafeSelect) {
    cafeSelect.innerHTML = '<option value="">-- Chọn quán cần gán thêm --</option>' + 
      (state.cafes || []).map(c => `<option value="${c.id}">${c.name} (${c.address || 'Chưa có ĐC'})</option>`).join('');
  }

  document.getElementById('hrDetailModal')?.classList.add('open');
}