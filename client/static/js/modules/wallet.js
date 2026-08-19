import { state, vnd } from '../state.js';
import { api } from '../api.js';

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
}