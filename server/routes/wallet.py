from flask import Blueprint, request
from utils import bad, get_conn, json_res, authenticate, allow, audit

wallet_bp = Blueprint("wallet", __name__)

# 1. API Nạp Coin vào ví cá nhân (Khi user bấm "Tôi đã chuyển khoản xong")
@wallet_bp.post("/api/wallets/<user_id>/top-up")
@authenticate
def top_up_personal_wallet(user_id):
    data = request.get_json(silent=True) or {}
    amount = float(data.get("amount") or data.get("coinAmount") or 0)

    if amount <= 0:
        return bad("Số tiền nạp phải lớn hơn 0")

    with get_conn() as conn, conn.cursor() as cur:
        # Tìm ví đúng theo user_id của cá nhân đang đăng nhập
        cur.execute("SELECT * FROM wallets WHERE user_id = %s FOR UPDATE", [user_id])
        w = cur.fetchone()
        
        # Nếu user này chưa có ví cá nhân, tiến hành tạo mới sạch sẽ cho user đó
        if not w:
            cur.execute(
                "INSERT INTO wallets(user_id, coin_balance, point_balance) VALUES(%s, 0, 0) RETURNING *",
                [user_id]
            )
            w = cur.fetchone()
            
        balance = float(w["coin_balance"]) + amount
        
        # Cập nhật số dư vào ví cá nhân
        cur.execute(
            "UPDATE wallets SET coin_balance = %s, updated_at = now() WHERE id = %s",
            [balance, w["id"]],
        )
        
        # Lưu lịch sử giao dịch
        cur.execute(
            """
            INSERT INTO wallet_transactions(wallet_id, kind, coin_amount, balance_after, note)
            VALUES(%s, 'top_up', %s, %s, %s)
            """,
            [w["id"], amount, balance, data.get("note") or "Nạp Coin vào ví cá nhân qua QR"],
        )
        audit(cur, request.user["sub"], "top_up", "wallet", w["id"], {"amount": amount})
        conn.commit()
        
    return json_res({"coinBalance": balance})


# 2. Webhook SePay nhận tiền tự động (Hỗ trợ cả GET để test trình duyệt và POST từ SePay)
# Sửa lại decorator nhận cả GET và POST để tránh lỗi 404
@wallet_bp.route("/api/webhook/bank-deposit", methods=["GET", "POST"])
def bank_webhook():
    if request.method == "GET":
        return json_res({"status": "active", "message": "Webhook endpoint is ready!"})

    data = request.get_json(silent=True) or {}
    content = str(data.get("content") or data.get("description") or "").upper()
    amount = float(data.get("transaction_amount") or data.get("amount") or 0)

    if amount <= 0:
        return json_res({"status": "error", "message": "Số tiền không hợp lệ"})

    if "TOPUP" in content:
        try:
            parts = content.split("TOPUP")
            user_code = parts[1].strip().split()[0]
            
            with get_conn() as conn, conn.cursor() as cur:
                cur.execute("SELECT id FROM users WHERE id::text ILIKE %s", [f"{user_code}%"])
                user = cur.fetchone()

                if user:
                    user_id = user["id"]
                    
                    cur.execute("SELECT * FROM wallets WHERE user_id = %s FOR UPDATE", [user_id])
                    w = cur.fetchone()
                    if not w:
                        cur.execute(
                            "INSERT INTO wallets(user_id, coin_balance, point_balance) VALUES(%s, 0, 0) RETURNING *",
                            [user_id]
                        )
                        w = cur.fetchone()

                    new_balance = float(w["coin_balance"] or 0) + amount

                    cur.execute("UPDATE wallets SET coin_balance = %s, updated_at = now() WHERE id = %s", [new_balance, w["id"]])
                    
                    cur.execute(
                        """
                        INSERT INTO wallet_transactions (wallet_id, kind, coin_amount, balance_after, note)
                        VALUES (%s, 'top_up', %s, %s, %s)
                        """,
                        [w["id"], 'top_up', amount, new_balance, f"Nạp tự động qua QR SePay: {amount}đ"]
                    )
                    conn.commit()
                    return json_res({"status": "success", "message": "Cộng Coin vào ví cá nhân thành công"})
        except Exception as e:
            return json_res({"status": "error", "message": str(e)})

    return json_res({"status": "ignored", "message": "Không tìm thấy cú pháp TOPUP"})


# 3. API lấy thông tin ví của user đang đăng nhập
@wallet_bp.get("/api/wallets/me")
@authenticate
def get_my_wallet():
    user_id = request.user["sub"]
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT * FROM wallets WHERE user_id = %s", [user_id])
        w = cur.fetchone()
        if not w:
            # Nếu user chưa có ví, tự động tạo mới ví 0 đồng
            cur.execute(
                "INSERT INTO wallets(user_id, coin_balance, point_balance) VALUES(%s, 0, 0) RETURNING *",
                [user_id]
            )
            w = cur.fetchone()
            conn.commit()
        return json_res(w)