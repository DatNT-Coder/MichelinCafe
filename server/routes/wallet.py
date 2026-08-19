from flask import Blueprint, request
from utils import bad, get_conn, json_res, authenticate, allow, audit
import os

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
@wallet_bp.route("/api/webhook/bank-deposit", methods=["GET", "POST"])
def bank_webhook():
    if request.method == "GET":
        return json_res({"status": "active", "message": "Webhook endpoint is ready!"})

    # ---- 1. XÁC THỰC REQUEST THỰC SỰ ĐẾN TỪ SEPAY ----
    # Bắt buộc phải có, nếu không bất kỳ ai biết URL này đều tự cộng tiền được.
    # Cấu hình API Key trong SePay Dashboard (Cấu hình Webhook) và đặt cùng
    # giá trị vào biến môi trường SEPAY_WEBHOOK_APIKEY trên Vercel.
    expected_key = os.getenv("SEPAY_WEBHOOK_APIKEY", "")
    if expected_key:
        auth_header = request.headers.get("Authorization", "")
        # SePay gửi dạng: Authorization: Apikey <your_key>
        if auth_header != f"Apikey {expected_key}":
            print(f"[SePay Webhook] Từ chối request - Authorization không hợp lệ: {auth_header!r}")
            return json_res({"status": "error", "message": "Unauthorized"}, 401)

    data = request.get_json(silent=True) or {}

    # In toàn bộ payload thật ra Vercel Runtime Logs để đối chiếu field
    # nếu vẫn còn lỗi không nạp được tiền - đây là cách chắc chắn nhất để
    # biết SePay thực sự gửi field tên gì.
    print(f"[SePay Webhook] Payload nhận được: {data}")

    # ---- 2. ĐỌC ĐÚNG FIELD THẬT TỪ SEPAY (khác với field test cũ) ----
    # SePay gửi field "transferAmount" (số tiền) và "transferType" ('in'/'out'),
    # không phải "transaction_amount"/"amount" như code cũ - đây là nguyên nhân
    # chính khiến local test được nhưng lên production không cộng tiền.
    transfer_type = str(data.get("transferType") or data.get("transfer_type") or "in").lower()
    if transfer_type != "in":
        return json_res({"status": "ignored", "message": "Bỏ qua giao dịch tiền ra (transferType != in)"})

    content = str(
        data.get("content")
        or data.get("description")
        or ""
    ).upper()
    amount = float(
        data.get("transferAmount")
        or data.get("transaction_amount")
        or data.get("amount")
        or 0
    )

    if amount <= 0:
        print(f"[SePay Webhook] Bỏ qua - amount = 0. Payload: {data}")
        return json_res({"status": "error", "message": "Số tiền không hợp lệ hoặc field payload không khớp"})

    if "TOPUP" in content:
        try:
            parts = content.split("TOPUP")
            user_code = parts[1].strip().split()[0]

            with get_conn() as conn, conn.cursor() as cur:
                cur.execute("SELECT id FROM users WHERE id::text ILIKE %s", [f"{user_code}%"])
                user = cur.fetchone()

                if not user:
                    print(f"[SePay Webhook] Không tìm thấy user với mã: {user_code}")
                    return json_res({"status": "error", "message": f"Không tìm thấy user với mã: {user_code}"})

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
                    [w["id"], amount, new_balance, f"Nạp tự động qua QR SePay: {amount}đ"]
                )
                conn.commit()
                print(f"[SePay Webhook] Thành công - user {user_id} +{amount}đ, số dư mới: {new_balance}đ")
                return json_res({"status": "success", "message": "Cộng tiền vào ví cá nhân thành công"})
        except Exception as e:
            print(f"[SePay Webhook] Lỗi xử lý: {e}")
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