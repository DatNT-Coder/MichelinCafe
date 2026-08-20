import { state, vnd } from '../state.js';
import { api } from '../api.js';
import { notify } from '../ui.js';

const KIND_LABELS = {
  top_up: { label: 'Nạp quỹ qua QR Code', color: '#1b5e3f' },
  commission: { label: 'Trừ hoa hồng tuyển dụng', color: '#b9382e' },
  refund: { label: 'Hoàn tiền đối soát', color: '#1b5e3f' },
  transfer_out: { label: 'Chuyển tiền nội bộ', color: '#b9382e' },
  transfer_in: { label: 'Nhận tiền nội bộ', color: '#1b5e3f' },
  point_reward: { label: 'Thưởng điểm', color: '#63508e' },
  point_spend: { label: 'Dùng điểm', color: '#63508e' },
};

export async function renderWallet() {
  const coinDisplay = document.getElementById('walletCoinDisplay');
  const pointDisplay = document.getElementById('walletPointDisplay');

  let totalCoin = 0;
  let totalPoint = 0;

  try {
    // Gọi API lấy thông tin ví cá nhân của user đang đăng nhập
    const wallet = await api('/api/wallets/me').catch(() => null);
    if (wallet) {
      totalCoin = Number(wallet.coin_balance || 0);
      totalPoint = Number(wallet.point_balance || 0);
    }
  } catch (e) {
    console.error("Lỗi tải ví cá nhân:", e);
  }

  if (coinDisplay) coinDisplay.textContent = typeof vnd === 'function' ? vnd(totalCoin) : `${new Intl.NumberFormat('vi-VN').format(Math.round(totalCoin))}đ`;
  if (pointDisplay) pointDisplay.textContent = `${new Intl.NumberFormat('vi-VN').format(Math.round(totalPoint))} Point`;

  renderTransactionHistory();
  loadTransferContacts();
}

// Render danh sách lịch sử giao dịch thật từ API (thay cho dữ liệu mẫu cũ)
async function renderTransactionHistory() {
  const container = document.getElementById('walletTransactionsList');
  if (!container) return;

  try {
    const list = await api('/api/wallets/me/transactions?limit=20');
    if (!Array.isArray(list) || list.length === 0) {
      container.innerHTML = `<div class="tr" style="justify-content: center; color: #8a978f;">Chưa có giao dịch nào.</div>`;
      return;
    }

    container.innerHTML = list.map((tx) => {
      const meta = KIND_LABELS[tx.kind] || { label: tx.kind, color: '#333' };
      let label = meta.label;
      if (tx.kind === 'transfer_out' && tx.counterparty_name) label = `Chuyển tiền cho ${tx.counterparty_name}`;
      if (tx.kind === 'transfer_in' && tx.counterparty_name) label = `Nhận tiền từ ${tx.counterparty_name}`;

      const amount = Number(tx.coin_amount || 0);
      const sign = amount >= 0 ? '+' : '-';
      const amountFmt = `${sign} ${new Intl.NumberFormat('vi-VN').format(Math.abs(Math.round(amount)))}đ`;
      const balanceFmt = `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(tx.balance_after || 0)))}đ`;
      const timeFmt = new Date(tx.created_at).toLocaleString('vi-VN');
      const shortId = `#TX-${String(tx.id).slice(0, 8).toUpperCase()}`;

      return `
        <div class="tr">
          <span style="font-weight: 600;">${shortId}</span>
          <span><b style="color:${meta.color};">${label}</b></span>
          <span><strong style="color:${meta.color};">${amountFmt}</strong></span>
          <span>${balanceFmt}</span>
          <span>${timeFmt}</span>
        </div>`;
    }).join('');
  } catch (e) {
    console.error('Lỗi tải lịch sử giao dịch:', e);
    container.innerHTML = `<div class="tr" style="justify-content: center; color: #b9382e;">Không tải được lịch sử giao dịch.</div>`;
  }
}

// Nạp danh bạ (người có thể chuyển tiền tới) vào ô chọn trong modal Chuyển tiền
async function loadTransferContacts() {
  const select = document.getElementById('transferToUserId');
  if (!select) return;

  try {
    const contacts = await api('/api/wallets/contacts');
    if (!Array.isArray(contacts) || contacts.length === 0) {
      select.innerHTML = `<option value="">-- Chưa có ai để chuyển tiền --</option>`;
      return;
    }
    select.innerHTML = `<option value="">-- Chọn người nhận --</option>` + contacts.map((c) =>
      `<option value="${c.id}">${c.full_name}${c.cafe_name ? ` (${c.cafe_name})` : ''} - ${c.email}</option>`
    ).join('');
  } catch (e) {
    select.innerHTML = `<option value="">-- Không tải được danh bạ --</option>`;
  }
}

// ---- Xử lý Submit Form Chuyển tiền nội bộ ----
document.getElementById('transferForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const toUserId = document.getElementById('transferToUserId').value;
  const amount = Number(document.getElementById('transferAmount').value);
  const note = document.getElementById('transferNote').value.trim();
  const pin = document.getElementById('transferPin').value.trim();
  const btn = document.getElementById('transferSubmitBtn');

  if (!toUserId) return notify('Vui lòng chọn người nhận');
  if (!amount || amount <= 0) return notify('Vui lòng nhập số tiền hợp lệ');
  if (!/^\d{6}$/.test(pin)) return notify('Mã PIN phải gồm đúng 6 chữ số');

  // UUID sinh phía client - giữ nguyên nếu phải gửi lại, chống trừ tiền 2 lần
  const transferRefId = crypto.randomUUID();

  btn.disabled = true;
  btn.textContent = 'Đang xử lý...';

  try {
    const res = await api('/api/wallets/transfer', {
      method: 'POST',
      body: JSON.stringify({ toUserId, amount, note, pin, transferRefId }),
    });
    notify(res.message || 'Chuyển tiền thành công!');
    document.getElementById('transferModal')?.classList.remove('open');
    e.target.reset();
    await renderWallet();
  } catch (err) {
    notify(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Xác nhận chuyển tiền';
  }
});

// ---- Xử lý Submit Form Thiết lập / Đổi mã PIN giao dịch ----
document.getElementById('setPinForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const currentPin = document.getElementById('currentPinInput')?.value.trim() || '';
  const newPin = document.getElementById('newPinInput').value.trim();
  const newPinConfirm = document.getElementById('newPinConfirmInput').value.trim();
  const btn = document.getElementById('setPinSubmitBtn');

  if (!/^\d{6}$/.test(newPin)) return notify('Mã PIN mới phải gồm đúng 6 chữ số');
  if (newPin !== newPinConfirm) return notify('Mã PIN xác nhận không khớp');

  btn.disabled = true;
  try {
    const res = await api('/api/wallets/set-pin', {
      method: 'POST',
      body: JSON.stringify({ currentPin, newPin }),
    });
    notify(res.message || 'Đã thiết lập mã PIN thành công!');
    document.getElementById('pinModal')?.classList.remove('open');
    e.target.reset();
  } catch (err) {
    notify(err.message);
  } finally {
    btn.disabled = false;
  }
});