import { state, vnd, shortId } from '../state.js';

export function renderInvoices() {
  const list = document.querySelector('.invoice-list');
  if (!list) return;
  const isAdmin = state.role === 'admin';

  list.innerHTML = `
    <div class="invoice-row head"><span>Mã HĐ</span><span>Ứng viên / Quán</span><span>Thời gian</span><span>Giá trị</span><span>Hoa hồng</span><span>Trạng thái</span></div>
    ${(state.invoices || []).map((invoice) => `
      <div class="invoice-row">
        <span><b>${shortId(invoice.id, 'INV')}</b></span>
        <span><b>${invoice.candidate_name}</b><small>${invoice.cafe_name}</small></span>
        <span>${new Date(invoice.created_at).toLocaleDateString('vi-VN')}</span>
        <span>${vnd(invoice.amount)}</span>
        <span><b>${vnd(invoice.commission_amount)}</b></span>
        <span class="status-wrap">
          <b class="status ${invoice.status === 'approved' ? 'paid' : (invoice.status === 'rejected' ? 'rejected' : 'pending')}">
            ${invoice.status === 'approved' ? 'Đã duyệt' : (invoice.status === 'rejected' ? 'Từ chối' : 'Chờ duyệt')}
          </b>
          ${(isAdmin && invoice.status === 'pending') ? `
            <span class="row-actions">
              <button data-invoice-action="approved" data-id="${invoice.id}">Duyệt</button>
              <button data-invoice-action="rejected" data-id="${invoice.id}">Từ chối</button>
            </span>
          ` : ''}
        </span>
      </div>
    `).join('') || '<div class="empty-row">Chưa có hóa đơn nào.</div>'}
  `;
}