import { state, vnd, shortId } from '../state.js';

export function renderReconciliations() {
  const section = document.querySelector('#reconcile .invoice-list');
  if (!section) return;

  section.innerHTML = `
    <div class="invoice-row head"><span>Mã phiếu</span><span>Đối tác / Kỳ</span><span>Doanh thu</span><span>Hoa hồng</span><span>Ngày tạo</span><span>Trạng thái</span></div>
    ${(state.reconciliations || []).map((item) => `
      <div class="invoice-row">
        <span><b>${shortId(item.id, 'REC')}</b></span>
        <span><b>${item.cafe_name}</b><small>${item.period_start} đến ${item.period_end}</small></span>
        <span>${vnd(item.total_revenue)}</span>
        <span><b>${vnd(item.total_commission)}</b></span>
        <span>${new Date(item.created_at).toLocaleDateString('vi-VN')}</span>
        <span class="status ${item.status === 'confirmed' ? 'paid' : 'pending'}">${item.status === 'confirmed' ? 'Đã xác nhận' : 'Chờ xác nhận'}</span>
      </div>
    `).join('') || '<div class="empty-row">Chưa có phiếu đối soát nào.</div>'}
  `;
}