import { state, vnd } from '../state.js';
import { api } from '../api.js';
import { notify } from '../ui.js';

const KIND_LABELS = {
  top_up: { label: 'Nạp quỹ qua QR Code', color: '#1b5e3f', icon: '💰', bg: '#e5f3ec' },
  commission: { label: 'Trừ hoa hồng tuyển dụng', color: '#b9382e', icon: '🧾', bg: '#fbe9e7' },
  refund: { label: 'Hoàn tiền đối soát', color: '#1b5e3f', icon: '↩️', bg: '#e5f3ec' },
  transfer_out: { label: 'Chuyển tiền nội bộ', color: '#b9382e', icon: '↗️', bg: '#fbe9e7' },
  transfer_in: { label: 'Nhận tiền nội bộ', color: '#1b5e3f', icon: '↙️', bg: '#e5f3ec' },
  point_reward: { label: 'Thưởng điểm', color: '#63508e', icon: '🎁', bg: '#f1edf7' },
  point_spend: { label: 'Dùng điểm', color: '#63508e', icon: '🎯', bg: '#f1edf7' },
};

let chartInstance = null;
let txFilters = { q: '', kind: 'all', from: '', to: '', offset: 0, limit: 15 };

export async function renderWallet() {
  const coinDisplay = document.getElementById('walletCoinDisplay');
  const pointDisplay = document.getElementById('walletPointDisplay');

  let totalCoin = 0;
  let totalPoint = 0;

  try {
    const wallet = await api('/api/wallets/me').catch(() => null);
    if (wallet) {
      totalCoin = Number(wallet.coin_balance || 0);
      totalPoint = Number(wallet.point_balance || 0);
    }
  } catch (e) {
    console.error('Lỗi tải ví cá nhân:', e);
  }

  if (coinDisplay) coinDisplay.textContent = typeof vnd === 'function' ? vnd(totalCoin) : `${new Intl.NumberFormat('vi-VN').format(Math.round(totalCoin))}đ`;
  if (pointDisplay) pointDisplay.textContent = `${new Intl.NumberFormat('vi-VN').format(Math.round(totalPoint))} Point`;

  renderTransactionHistory(true);
  renderCashflowChart(7);
  loadTransferContacts();
}

// ============ BIỂU ĐỒ DÒNG TIỀN ============
async function renderCashflowChart(days = 7) {
  const canvas = document.getElementById('walletCashflowChart');
  if (!canvas) return;

  let data = [];
  try {
    data = await api(`/api/wallets/me/chart?days=${days}`);
  } catch (e) {
    console.error('Lỗi tải biểu đồ:', e);
    return;
  }

  let Chart;
  try {
    ({ default: Chart } = await import('https://cdn.jsdelivr.net/npm/chart.js@4.4.4/auto/+esm'));
  } catch (e) {
    console.error('Không tải được thư viện biểu đồ:', e);
    return;
  }

  const labels = data.map((d) => new Date(d.date).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }));
  const inData = data.map((d) => Number(d.total_in));
  const outData = data.map((d) => Number(d.total_out));

  // Dọn canvas triệt để trước khi vẽ mới - dùng cả biến nội bộ lẫn API
  // tra cứu của Chart.js để tránh lỗi "Canvas is already in use" nếu có
  // instance cũ chưa được dọn đúng cách (VD: do lỗi ở lần render trước).
  if (chartInstance) {
    chartInstance.destroy();
    chartInstance = null;
  }
  const existing = Chart.getChart ? Chart.getChart(canvas) : null;
  if (existing) existing.destroy();

  chartInstance = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Tiền vào', data: inData, backgroundColor: '#1b5e3f', borderRadius: 4, maxBarThickness: 18 },
        { label: 'Tiền ra', data: outData, backgroundColor: '#b9382e', borderRadius: 4, maxBarThickness: 18 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${new Intl.NumberFormat('vi-VN').format(ctx.raw)}đ`,
          },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: 10 } } },
        y: {
          ticks: {
            callback: (v) => new Intl.NumberFormat('vi-VN', { notation: 'compact' }).format(v),
            font: { size: 10 },
          },
        },
      },
    },
  });
}

document.querySelectorAll('.chart-range-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.chart-range-btn').forEach((b) => {
      b.classList.remove('active-range');
      b.style.background = '#fff';
      b.style.color = '#445048';
      b.style.borderColor = '#d8ded9';
    });
    btn.classList.add('active-range');
    btn.style.background = '#1b5e3f';
    btn.style.color = '#fff';
    btn.style.borderColor = '#1b5e3f';
    renderCashflowChart(Number(btn.dataset.days));
  });
});

// ============ LỊCH SỬ GIAO DỊCH: TÌM KIẾM / LỌC / PHÂN TRANG ============
function renderTxRow(tx) {
  const meta = KIND_LABELS[tx.kind] || { label: tx.kind, color: '#333', icon: '💳', bg: '#eef1ef' };
  let label = meta.label;
  if (tx.kind === 'transfer_out' && tx.counterparty_name) label = `Chuyển tiền cho ${tx.counterparty_name}`;
  if (tx.kind === 'transfer_in' && tx.counterparty_name) label = `Nhận tiền từ ${tx.counterparty_name}`;

  const amount = Number(tx.coin_amount || 0);
  const sign = amount >= 0 ? '+' : '-';
  const amountFmt = `${sign}${new Intl.NumberFormat('vi-VN').format(Math.abs(Math.round(amount)))}đ`;
  const balanceFmt = new Intl.NumberFormat('vi-VN').format(Math.round(Number(tx.balance_after || 0)));
  const dateObj = new Date(tx.created_at);
  const dateFmt = dateObj.toLocaleDateString('vi-VN');
  const timeFmt = dateObj.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const shortId = `#TX-${String(tx.id).slice(0, 8).toUpperCase()}`;
  const subtitle = tx.note ? tx.note : `${dateFmt} ${timeFmt}`;

  return `
    <div class="tx-row" style="display:flex; align-items:center; gap:14px; padding:14px 6px; border-bottom:1px solid #eef1ef;">
      <div style="width:40px; height:40px; border-radius:50%; background:${meta.bg}; display:flex; align-items:center; justify-content:center; font-size:18px; flex-shrink:0;">
        ${meta.icon}
      </div>
      <div style="flex:1; min-width:0;">
        <div style="font-weight:600; font-size:14px; color:#1c231f; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${label}</div>
        <div style="font-size:12px; color:#8a978f; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${shortId} · ${subtitle}</div>
      </div>
      <div style="text-align:right; flex-shrink:0;">
        <div style="font-weight:700; font-size:14px; color:${meta.color};">${amountFmt}</div>
        <div style="font-size:11.5px; color:#8a978f; margin-top:2px;">Số dư: ${balanceFmt}đ</div>
      </div>
    </div>`;
}

async function renderTransactionHistory(reset = true) {
  const container = document.getElementById('walletTransactionsList');
  const loadMoreBtn = document.getElementById('txLoadMoreBtn');
  if (!container) return;

  if (reset) {
    txFilters.offset = 0;
    container.innerHTML = `<div class="tr" style="justify-content:center;color:#8a978f;padding:20px 0;">Đang tải...</div>`;
  }

  const params = new URLSearchParams({ limit: txFilters.limit, offset: txFilters.offset });
  if (txFilters.q) params.set('q', txFilters.q);
  if (txFilters.kind && txFilters.kind !== 'all') params.set('kind', txFilters.kind);
  if (txFilters.from) params.set('from', txFilters.from);
  if (txFilters.to) params.set('to', txFilters.to);

  try {
    const res = await api(`/api/wallets/me/transactions?${params.toString()}`);
    const items = res.items || [];
    const total = res.total || 0;

    if (reset) container.innerHTML = '';

    if (items.length === 0 && reset) {
      container.innerHTML = `<div class="tr" style="justify-content:center;color:#8a978f;padding:20px 0;">Không tìm thấy giao dịch phù hợp.</div>`;
    } else {
      container.insertAdjacentHTML('beforeend', items.map(renderTxRow).join(''));
    }

    txFilters.offset += items.length;
    const loadedCount = container.querySelectorAll('.tx-row').length;
    if (loadMoreBtn) loadMoreBtn.style.display = loadedCount < total ? 'inline-block' : 'none';
  } catch (e) {
    console.error('Lỗi tải lịch sử giao dịch:', e);
    if (reset) container.innerHTML = `<div class="tr" style="justify-content:center;color:#b9382e;padding:20px 0;">Không tải được lịch sử giao dịch.</div>`;
  }
}

function debounce(fn, delay) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), delay);
  };
}

document.getElementById('txSearchInput')?.addEventListener('input', debounce(() => {
  txFilters.q = document.getElementById('txSearchInput').value.trim();
  renderTransactionHistory(true);
}, 400));

document.getElementById('txKindFilter')?.addEventListener('change', () => {
  txFilters.kind = document.getElementById('txKindFilter').value;
  renderTransactionHistory(true);
});

document.getElementById('txFromFilter')?.addEventListener('change', () => {
  txFilters.from = document.getElementById('txFromFilter').value;
  renderTransactionHistory(true);
});

document.getElementById('txToFilter')?.addEventListener('change', () => {
  txFilters.to = document.getElementById('txToFilter').value;
  renderTransactionHistory(true);
});

document.getElementById('txClearFiltersBtn')?.addEventListener('click', () => {
  txFilters = { q: '', kind: 'all', from: '', to: '', offset: 0, limit: 15 };
  const searchEl = document.getElementById('txSearchInput');
  const kindEl = document.getElementById('txKindFilter');
  const fromEl = document.getElementById('txFromFilter');
  const toEl = document.getElementById('txToFilter');
  if (searchEl) searchEl.value = '';
  if (kindEl) kindEl.value = 'all';
  if (fromEl) fromEl.value = '';
  if (toEl) toEl.value = '';
  renderTransactionHistory(true);
});

document.getElementById('txLoadMoreBtn')?.addEventListener('click', () => renderTransactionHistory(false));

// ============ DANH BẠ CHUYỂN TIỀN ============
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

// ============ SUBMIT FORM CHUYỂN TIỀN ============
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

// ============ SUBMIT FORM THIẾT LẬP / ĐỔI MÃ PIN ============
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