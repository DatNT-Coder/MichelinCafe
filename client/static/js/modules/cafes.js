import { state, vnd, initials } from '../state.js';

export function renderCafes() {
  const tables = document.querySelectorAll('.cafe-list');
  const isAdmin = state.role === 'admin';

  tables.forEach((table) => {
    table.innerHTML = `
      <div class="tr th">
        <span>Đối tác</span>
        <span>Hạng</span>
        <span>HR phụ trách</span>
        <span>Hoa hồng</span>
        <span>Ví Coin</span>
        <span>Trạng thái</span>
        <span>Chi tiết</span>
      </div>
      ${(state.cafes || []).map((cafe) => `
        <div class="tr row-hover" data-cafe-id="${cafe.id}">
          <span class="cafe-cell" style="cursor: pointer;">
            <b class="cafe-logo amber">${initials(cafe.name).slice(0, 1)}</b>
            <span>
              <b>${cafe.name}</b>
              <small>${cafe.address || ''}</small>
            </span>
          </span>
          <span class="tier gold">${cafe.tier_name || 'Bạc'}</span>
          <span><small>${cafe.assigned_hrs || 'Chưa phân công'}</small></span>
          <span><b>${Number(cafe.commission_rate || 0)}%</b></span>
          <span><b>${vnd(cafe.coin_balance)}</b></span>
          <span class="status ${cafe.status === 'active' ? 'paid' : 'pending'}">
            ${cafe.status === 'active' ? 'Đang hợp tác' : 'Tạm dừng'}
          </span>
          <span class="row-actions">
            <button type="button" class="btn-view-cafe" data-id="${cafe.id}" title="Xem chi tiết">👁 Xem</button>
            ${isAdmin ? `
              <button type="button" data-cafe-action="toggle-status" data-id="${cafe.id}" data-current="${cafe.status}">
                ${cafe.status === 'active' ? 'Tắt' : 'Bật'}
              </button>
            ` : ''}
          </span>
        </div>
      `).join('') || '<div class="empty-row">Chưa có quán cafe nào.</div>'}
    `;
  });
}

// HÀM XEM NHANH THÔNG TIN QUÁN
export function showCafeQuickDetail(cafeId) {
  const cafe = (state.cafes || []).find((c) => String(c.id) === String(cafeId));
  if (!cafe) return;

  const logo = document.getElementById('quickCafeLogo');
  const name = document.getElementById('quickCafeName');
  const status = document.getElementById('quickCafeStatus');
  const rep = document.getElementById('quickCafeRep');
  const email = document.getElementById('quickCafeEmail');
  const phone = document.getElementById('quickCafePhone');
  const tier = document.getElementById('quickCafeTier');
  const addr = document.getElementById('quickCafeAddress');
  const coin = document.getElementById('quickCafeCoin');
  const point = document.getElementById('quickCafePoint');
  const bank = document.getElementById('quickCafeBank');
  const hrs = document.getElementById('quickCafeHrs');

  if (logo) logo.textContent = initials(cafe.name || 'CF').slice(0, 2);
  if (name) name.textContent = cafe.name || 'Quán đối tác';
  if (status) {
    status.className = `status ${cafe.status === 'active' ? 'paid' : 'pending'}`;
    status.textContent = cafe.status === 'active' ? 'Đang hợp tác' : 'Tạm dừng';
  }
  if (rep) rep.textContent = cafe.representative_name || 'Chưa cập nhật';
  if (email) email.textContent = cafe.partner_email || 'Chưa có email đối tác';
  if (phone) phone.textContent = cafe.phone || 'Chưa cập nhật';
  if (tier) tier.textContent = `${cafe.tier_name || 'Bạc'} (Chiết khấu: ${Number(cafe.commission_rate || 0)}%)`;
  if (addr) addr.textContent = cafe.address || 'Chưa cập nhật địa chỉ';
  if (coin) coin.textContent = `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(cafe.coin_balance || 0)))} Coin`;
  if (point) point.textContent = `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(cafe.point_balance || 0)))} Point`;
  if (bank) bank.textContent = cafe.bank_account || 'Chưa cập nhật tài khoản ngân hàng';
  if (hrs) hrs.textContent = cafe.assigned_hrs || 'Chưa phân công HR phụ trách';

  document.getElementById('cafeDetailModal')?.classList.add('open');
}